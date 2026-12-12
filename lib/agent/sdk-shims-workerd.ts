// Workerd-targeted shims for the OpenAI Agents SDK. The package exposes these through a
// "workerd" export condition, but the Next/Turbopack server build resolves the default
// (Node) condition, whose AsyncLocalStorage.enterWith() is unimplemented on Workers.
// @ts-expect-error -- untyped .mjs file inside the dependency
export * from "../../node_modules/@openai/agents-core/dist/shims/shims-workerd.mjs";
