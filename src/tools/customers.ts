import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ZipStationApi } from "../api.js";

const CUSTOMER_FIELDS =
  "Each customer includes `externalUserId` (the customer's user id in the project's own product, resolved via the " +
  "project's User Lookup settings or set manually), `tags`, `properties` (custom key/value data), `notes`, `isBanned`, " +
  "and open/closed/total ticket counts.";

export function registerCustomerTools(server: McpServer, api: ZipStationApi) {
  server.registerTool(
    "list_customers",
    {
      title: "List customers",
      description:
        "List and search customers in a company. Customers are per-project and keyed by email. " +
        "Use `email` for an exact match (e.g. a ticket's customerEmail) or `query` for a case-insensitive search over name and email. " +
        CUSTOMER_FIELDS,
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        projectId: z.string().optional().describe("Limit to a single project. Recommended with `email`, since the same email can exist in several projects."),
        email: z.string().optional().describe("Exact customer email address."),
        query: z.string().optional().describe("Case-insensitive search over customer name and email."),
        page: z.number().int().positive().optional().describe("Page number (1-based). Default 1."),
        resultsPerPage: z.number().int().positive().max(100).optional().describe("Results per page. Default 25."),
      },
    },
    async ({ companyId, projectId, email, query, page, resultsPerPage }) => {
      const params = new URLSearchParams();
      if (projectId) params.set("projectId", projectId);
      if (email) params.set("email", email.trim());
      if (query) params.set("query", query);
      if (page) params.set("page", String(page));
      if (resultsPerPage) params.set("resultsPerPage", String(resultsPerPage));
      const qs = params.toString();
      const result = await api.get<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/customers${qs ? `?${qs}` : ""}`
      );
      return {
        content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
      };
    }
  );

  server.registerTool(
    "get_customer",
    {
      title: "Get customer",
      description: "Fetch a customer by internal ID. " + CUSTOMER_FIELDS,
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        customerId: z.string().describe("Internal customer ID (24-char ObjectId)."),
      },
    },
    async ({ companyId, customerId }) => {
      const customer = await api.get<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/customers/${encodeURIComponent(customerId)}`
      );
      return {
        content: [{ type: "text" as const, text: JSON.stringify(customer, null, 2) }],
      };
    }
  );
}
