import { parse, type Node } from "acorn";

export class UnsupportedSyntax extends Error {
  constructor(what: string) {
    super(`UnsupportedSyntax: ${what}`);
    this.name = "UnsupportedSyntax";
  }
}

export class ProgramLimit extends Error {
  constructor(what: string) {
    super(`ProgramLimit: ${what}`);
    this.name = "ProgramLimit";
  }
}

export type ShopApi = Record<string, (...args: unknown[]) => Promise<unknown>>;
export type Caps = { maxCalls: number; maxStatements: number; timeoutMs: number };

type AnyNode = Node & { [key: string]: unknown };
type Ctx = {
  shop: ShopApi;
  caps: Caps;
  env: Map<string, unknown>;
  calls: number;
  statements: number;
  start: number;
  last: unknown;
};

const SHOP = Symbol("shop");
const BLOCKED_KEYS = new Set(["constructor", "__proto__", "prototype", "then", "call", "apply", "bind"]);

function tick(ctx: Ctx) {
  ctx.statements += 1;
  if (ctx.statements > ctx.caps.maxStatements) throw new ProgramLimit("too many statements");
  if (Date.now() - ctx.start > ctx.caps.timeoutMs) throw new ProgramLimit("timeout");
}

function truthy(v: unknown): boolean {
  return Boolean(v);
}

async function evalExpr(node: AnyNode, ctx: Ctx): Promise<unknown> {
  switch (node.type) {
    case "Literal":
      return node.value;
    case "Identifier": {
      const name = node.name as string;
      if (ctx.env.has(name)) return ctx.env.get(name);
      if (name === "undefined") return undefined;
      throw new UnsupportedSyntax(`Identifier ${name}`);
    }
    case "ArrayExpression":
      return Promise.all((node.elements as AnyNode[]).map((e) => evalExpr(e, ctx)));
    case "ObjectExpression": {
      const out: Record<string, unknown> = {};
      for (const prop of node.properties as AnyNode[]) {
        if (prop.type !== "Property" || prop.kind !== "init" || prop.computed) {
          throw new UnsupportedSyntax(prop.type as string);
        }
        const keyNode = prop.key as AnyNode;
        const key = keyNode.type === "Identifier" ? (keyNode.name as string) : String(keyNode.value);
        out[key] = await evalExpr(prop.value as AnyNode, ctx);
      }
      return out;
    }
    case "UnaryExpression": {
      const v = await evalExpr(node.argument as AnyNode, ctx);
      switch (node.operator) {
        case "!":
          return !v;
        case "-":
          return -(v as number);
        case "+":
          return +(v as number);
        case "void":
          return undefined;
        default:
          throw new UnsupportedSyntax(`Unary ${node.operator}`);
      }
    }
    case "BinaryExpression": {
      const l = (await evalExpr(node.left as AnyNode, ctx)) as never;
      const r = (await evalExpr(node.right as AnyNode, ctx)) as never;
      switch (node.operator) {
        case "+":
          return (l as number) + (r as number);
        case "-":
          return (l as number) - (r as number);
        case "*":
          return (l as number) * (r as number);
        case "/":
          return (l as number) / (r as number);
        case "%":
          return (l as number) % (r as number);
        case "<":
          return l < r;
        case "<=":
          return l <= r;
        case ">":
          return l > r;
        case ">=":
          return l >= r;
        case "==":
        case "===":
          return l === r;
        case "!=":
        case "!==":
          return l !== r;
        default:
          throw new UnsupportedSyntax(`Binary ${node.operator}`);
      }
    }
    case "LogicalExpression": {
      const l = await evalExpr(node.left as AnyNode, ctx);
      if (node.operator === "&&") return truthy(l) ? evalExpr(node.right as AnyNode, ctx) : l;
      if (node.operator === "||") return truthy(l) ? l : evalExpr(node.right as AnyNode, ctx);
      if (node.operator === "??") return l ?? (await evalExpr(node.right as AnyNode, ctx));
      throw new UnsupportedSyntax(`Logical ${node.operator}`);
    }
    case "ConditionalExpression":
      return truthy(await evalExpr(node.test as AnyNode, ctx))
        ? evalExpr(node.consequent as AnyNode, ctx)
        : evalExpr(node.alternate as AnyNode, ctx);
    case "MemberExpression": {
      const obj = await evalExpr(node.object as AnyNode, ctx);
      if (obj === SHOP) throw new UnsupportedSyntax("shop method used as a value");
      const key = node.computed
        ? await evalExpr(node.property as AnyNode, ctx)
        : ((node.property as AnyNode).name as string);
      if (BLOCKED_KEYS.has(String(key))) throw new UnsupportedSyntax(`member ${String(key)}`);
      return (obj as Record<string, unknown>)?.[key as string];
    }
    case "CallExpression": {
      const callee = node.callee as AnyNode;
      if (callee.type !== "MemberExpression" || callee.computed) {
        throw new UnsupportedSyntax("only shop.<method>(...) calls are allowed");
      }
      const target = await evalExpr(callee.object as AnyNode, ctx);
      if (target !== SHOP) throw new UnsupportedSyntax("only shop.<method>(...) calls are allowed");
      const method = (callee.property as AnyNode).name as string;
      const fn = ctx.shop[method];
      if (typeof fn !== "function") {
        throw new UnsupportedSyntax(
          `unknown shop method ${method}; use camelCase: searchProducts, getOffers, getReviews, buildCart, applyCoupon, getCart, requestCheckout`,
        );
      }
      const args: unknown[] = [];
      for (const a of node.arguments as AnyNode[]) {
        if (a.type === "SpreadElement") throw new UnsupportedSyntax("SpreadElement");
        args.push(await evalExpr(a, ctx));
      }
      ctx.calls += 1;
      if (ctx.calls > ctx.caps.maxCalls) throw new ProgramLimit("too many calls");
      const remaining = ctx.caps.timeoutMs - (Date.now() - ctx.start);
      if (remaining <= 0) throw new ProgramLimit("timeout");
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new ProgramLimit("timeout")), remaining);
      });
      try {
        return await Promise.race([fn(...args), timeout]);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }
    case "AwaitExpression":
      return evalExpr(node.argument as AnyNode, ctx);
    case "AssignmentExpression": {
      const left = node.left as AnyNode;
      if (left.type !== "Identifier") throw new UnsupportedSyntax("assignment target");
      const name = left.name as string;
      if (!ctx.env.has(name)) throw new UnsupportedSyntax(`assignment to unknown ${name}`);
      const cur = ctx.env.get(name);
      const rhs = await evalExpr(node.right as AnyNode, ctx);
      const op = node.operator as string;
      let value: unknown;
      if (op === "=") value = rhs;
      else if (op === "+=") value = (cur as number) + (rhs as number);
      else if (op === "-=") value = (cur as number) - (rhs as number);
      else throw new UnsupportedSyntax(`Assignment ${op}`);
      ctx.env.set(name, value);
      return value;
    }
    default:
      throw new UnsupportedSyntax(node.type);
  }
}

async function execStatements(nodes: AnyNode[], ctx: Ctx): Promise<{ done: boolean }> {
  for (const node of nodes) {
    const r = await execStatement(node, ctx);
    if (r.done) return r;
  }
  return { done: false };
}

async function execStatement(node: AnyNode, ctx: Ctx): Promise<{ done: boolean }> {
  tick(ctx);
  switch (node.type) {
    case "VariableDeclaration": {
      for (const d of node.declarations as AnyNode[]) {
        const id = d.id as AnyNode;
        if (id.type !== "Identifier") throw new UnsupportedSyntax("destructuring");
        ctx.env.set(id.name as string, d.init ? await evalExpr(d.init as AnyNode, ctx) : undefined);
      }
      return { done: false };
    }
    case "ExpressionStatement":
      ctx.last = await evalExpr(node.expression as AnyNode, ctx);
      return { done: false };
    case "IfStatement": {
      const branch = truthy(await evalExpr(node.test as AnyNode, ctx))
        ? (node.consequent as AnyNode)
        : ((node.alternate as AnyNode | null) ?? null);
      if (!branch) return { done: false };
      return execStatement(branch, ctx);
    }
    case "BlockStatement":
      return execStatements(node.body as AnyNode[], ctx);
    case "ForStatement": {
      const init = node.init as AnyNode | null;
      if (!init || init.type !== "VariableDeclaration" || (init.declarations as AnyNode[]).length !== 1) {
        throw new UnsupportedSyntax("for: only `for (let i = N; i < M; i++)`");
      }
      const d = (init.declarations as AnyNode[])[0];
      if ((d.id as AnyNode).type !== "Identifier" || !d.init || (d.init as AnyNode).type !== "Literal") {
        throw new UnsupportedSyntax("for: numeric init required");
      }
      const name = (d.id as AnyNode).name as string;
      ctx.env.set(name, (d.init as AnyNode).value);
      for (;;) {
        const test = node.test as AnyNode | null;
        if (!test || test.type !== "BinaryExpression") throw new UnsupportedSyntax("for: comparison test required");
        const left = test.left as AnyNode;
        const right = test.right as AnyNode;
        if (left.type !== "Identifier" || (left.name as string) !== name) {
          throw new UnsupportedSyntax("for: test must compare the loop counter");
        }
        const bound = await evalExpr(right, ctx);
        const i = ctx.env.get(name) as number;
        const op = test.operator as string;
        const keep =
          (op === "<" && i < (bound as number)) ||
          (op === "<=" && i <= (bound as number)) ||
          (op === ">" && i > (bound as number)) ||
          (op === ">=" && i >= (bound as number));
        if (!keep) break;
        const r = await execStatement(node.body as AnyNode, ctx);
        if (r.done) return r;
        const upd = node.update as AnyNode | null;
        const cur = ctx.env.get(name) as number;
        if (upd?.type === "UpdateExpression") ctx.env.set(name, upd.operator === "++" ? cur + 1 : cur - 1);
        else if (upd?.type === "AssignmentExpression" && upd.operator === "+=") {
          ctx.env.set(name, cur + ((await evalExpr(upd.right as AnyNode, ctx)) as number));
        } else throw new UnsupportedSyntax("for: update must be i++ or i += n");
      }
      return { done: false };
    }
    default:
      throw new UnsupportedSyntax(node.type);
  }
}

export async function runProgram(
  source: string,
  shop: ShopApi,
  caps: Caps,
): Promise<{ calls: number; result: unknown; logs: string[] }> {
  const ast = parse(source, { ecmaVersion: 2022, sourceType: "module" }) as unknown as AnyNode;
  if (ast.type !== "Program") throw new UnsupportedSyntax("not a program");
  const ctx: Ctx = { shop, caps, env: new Map([["shop", SHOP]]), calls: 0, statements: 0, start: Date.now(), last: undefined };
  await execStatements(ast.body as AnyNode[], ctx);
  return { calls: ctx.calls, result: ctx.last, logs: [] };
}
