import "dotenv/config";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const url = new URL("https://countersign.mohitchdev.me/api/mcp");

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
  const transport = new StreamableHTTPClientTransport(url, {
    requestInit: { headers: { authorization: `Bearer ${process.env.MCP_DEMO_TOKEN}` } },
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
  const cheapest = offers.filter((o: { inStock: boolean }) => o.inStock).sort((a: { priceMinor: number }, b: { priceMinor: number }) => a.priceMinor - b.priceMinor)[0];
  console.log("cheapest offer:", cheapest.merchant, cheapest.priceMinor);

  const cart = parse(
    await client.callTool({ name: "build_cart", arguments: { items: [{ offerId: cheapest.id, qty: 1 }] } }),
  );
  console.log("cart total:", cart.totalMinor);

  const pending = parse(await client.callTool({ name: "request_checkout", arguments: {} }));
  console.log("PENDING APPROVAL:", JSON.stringify(pending));

  parse(await client.callTool({ name: "build_cart", arguments: { items: [{ offerId: cheapest.id, qty: 6 }] } }));
  const blocked = parse(await client.callTool({ name: "request_checkout", arguments: {} }));
  console.log("policy via MCP:", JSON.stringify(blocked));

  await client.close();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
