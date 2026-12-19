process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ??
  "postgres://countersign:countersign@localhost:5435/countersign_test";
process.env.DATABASE_DRIVER = "pg";
process.env.SESSION_SECRET ??= "test-secret-0123456789abcdef";
process.env.LLM_API_BASE ??= "http://localhost:1/v1";
process.env.LLM_MODEL ??= "test-model";
process.env.LLM_API_KEY ??= "test-key";
process.env.LLM_MAX_USD_PER_RUN ??= "0.25";
process.env.MCP_DEMO_TOKEN ??= "test-mcp-token";
process.env.APP_BASE_URL ??= "http://localhost:3000";
