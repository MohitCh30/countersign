import "dotenv/config";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { Offer } from "../lib/shop/catalog";

function parse(res: unknown) {
  const content = ((res as { content?: unknown }).content ?? []) as { type: string; text?: string }[];
  const text = content[0]?.text ?? "null";
  try {
    return JSON.parse(text);
  } catch {
    return { raw: text };
  }
}

async function main() {
  const token = process.env.COUNTERSIGN_MCP_TOKEN;
  if (!token || !process.env.APP_BASE_URL) {
    throw new Error("Use a personal token from Connect and set APP_BASE_URL.");
  }
  const url = new URL("/api/mcp", process.env.APP_BASE_URL);
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { authorization: `Bearer ${token}` } },
  });
  const client = new Client({ name: "countersign-demo", version: "1.0.0" });
  await client.connect(transport);

  const tools = await client.listTools();
  console.log("tools:", tools.tools.map((t) => t.name).join(", "));

  const products = parse(
    await client.callTool({ name: "search_products", arguments: { query: "keyboard", maxPriceRupees: 5000, limit: 3 } }),
  );
  console.log("search:", products.map((p: { name: string; minPriceMinor: number }) => `${p.name} (${p.minPriceMinor})`).join(" | "));

  const offers = parse(
    await client.callTool({ name: "get_offers", arguments: { productId: products[0].id } }),
  );
  const cheapest = (offers as Offer[]).find((o) => o.inStock);
  if (!cheapest) throw new Error("No in-stock offer.");
  console.log("Lowest delivered price", cheapest.merchant, cheapest.priceMinor + cheapest.shippingMinor);

  const cart = parse(
    await client.callTool({ name: "build_cart", arguments: { items: [{ offerId: cheapest.id, qty: 1 }] } }),
  );
  console.log("cart total:", cart.totalMinor);

  const pending = parse(await client.callTool({ name: "request_checkout", arguments: {} }));
  if (!pending.pendingActionId) throw new Error("No receipt created.");
  console.log("Review in the original browser", pending.pendingActionId);

  parse(await client.callTool({ name: "build_cart", arguments: { items: [{ offerId: cheapest.id, qty: 6 }] } }));
  const blocked = await client.callTool({ name: "request_checkout", arguments: {} });
  if (!blocked.isError || !JSON.stringify(blocked.content).includes("QTY_CAP")) {
    throw new Error("Expected an oversized cart to be blocked.");
  }
  console.log("The server blocked six keyboards.");

  await client.close();
}

main().catch(() => {
  console.error("MCP demo failed. Check APP_BASE_URL, the catalogue and your personal token from Connect.");
  process.exit(1);
});
