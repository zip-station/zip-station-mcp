import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { ZipStationApi } from "../api.js";

const TICKET_STATUSES = ["Open", "Pending", "Resolved", "Closed", "Merged", "Abandoned"] as const;
const TICKET_PRIORITIES = ["Low", "Normal", "High", "Urgent"] as const;

// Mirrors the SPA's plainTextToHtml (TicketDetailPage.tsx) so a plain-text draft
// lands in the TipTap composer with the same paragraph/line-break structure.
function escapeHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

function plainTextToHtml(text: string): string {
  if (!text.trim()) return "";
  const paragraphs = text.split(/\n\s*\n+/).filter((p) => p.length > 0);
  return paragraphs.map((p) => `<p>${p.split("\n").map(escapeHtml).join("<br>")}</p>`).join("<p></p>");
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>\s*<p>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, "&")
    .trim();
}

export function registerTicketTools(server: McpServer, api: ZipStationApi) {
  server.registerTool(
    "list_tickets",
    {
      title: "List tickets",
      description:
        "List and search tickets in a company across every status. Returns a paginated set ordered by newest first. " +
        "Omit `status` to see tickets in all states; pass one or more states to filter (e.g. ['Open','Pending']). " +
        "Use `query` for free-text search over subject, customer name/email, and ticket number.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        projectId: z.string().optional().describe("Limit to a single project. Omit to search across all accessible projects."),
        status: z
          .array(z.enum(TICKET_STATUSES))
          .optional()
          .describe("Filter to one or more states. Omit to include every state (Open, Pending, Resolved, Closed, Merged, Abandoned)."),
        priority: z.enum(TICKET_PRIORITIES).optional().describe("Filter by priority."),
        query: z.string().optional().describe("Free-text search over subject, customer name/email, and ticket number."),
        assignedTo: z
          .string()
          .optional()
          .describe("Filter by assignee. Use 'me' for your own tickets, 'unassigned' for unassigned, or a user ID."),
        page: z.number().int().positive().optional().describe("Page number (1-based). Default 1."),
        resultsPerPage: z.number().int().positive().max(100).optional().describe("Results per page. Default 25."),
      },
    },
    async ({ companyId, projectId, status, priority, query, assignedTo, page, resultsPerPage }) => {
      const params = new URLSearchParams();
      if (projectId) params.set("projectId", projectId);
      if (status) for (const s of status) params.append("status", s);
      if (priority) params.set("priority", priority);
      if (query) params.set("query", query);
      if (assignedTo) params.set("assignedTo", assignedTo);
      if (page) params.set("page", String(page));
      if (resultsPerPage) params.set("resultsPerPage", String(resultsPerPage));
      const qs = params.toString();
      const result = await api.get<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets${qs ? `?${qs}` : ""}`
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(result, null, 2) },
        ],
      };
    }
  );

  server.registerTool(
    "create_ticket",
    {
      title: "Create ticket",
      description:
        "Open a new ticket in a project. The ticket starts in the Open state and is assigned the next ticket number. " +
        "Provide `bodyHtml` (and/or `body`) to seed the first message; omit both to create an empty ticket. " +
        "If `subject` is omitted, the project's subject template is used.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        projectId: z.string().describe("Project the ticket belongs to."),
        subject: z.string().optional().describe("Ticket subject. Omit to use the project's subject template."),
        priority: z.enum(TICKET_PRIORITIES).optional().describe("Priority. Default Normal."),
        customerName: z.string().optional().describe("Customer's display name."),
        customerEmail: z.string().optional().describe("Customer's email address."),
        tags: z.array(z.string()).optional().describe("Tags to apply to the ticket."),
        bodyHtml: z.string().optional().describe("First message body (HTML). Omit to create a ticket with no initial message."),
        body: z.string().optional().describe("Plaintext fallback for the first message. Defaults to a stripped version of bodyHtml."),
      },
    },
    async ({ companyId, projectId, subject, priority, customerName, customerEmail, tags, bodyHtml, body }) => {
      const plain = body ?? (bodyHtml ? bodyHtml.replace(/<[^>]+>/g, "") : undefined);
      const ticket = await api.post<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets`,
        {
          projectId,
          subject: subject ?? "",
          priority: priority ?? "Normal",
          customerName,
          customerEmail,
          tags,
          body: plain,
          bodyHtml,
        }
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(ticket, null, 2) },
        ],
      };
    }
  );

  server.registerTool(
    "get_ticket",
    {
      title: "Get ticket",
      description:
        "Fetch a ticket by internal ID, including its messages, linked tickets and metadata. " +
        "Also returns `customer`: the ticket's customer record (matched by email within the project) with " +
        "`externalUserId` (the customer's user id in the project's own product), `tags`, `properties`, `notes` and ticket counts. " +
        "`customer` is null if no customer record exists or you lack the CustomersView permission. " +
        "Note `ticket.tags` are the ticket's own tags; `customer.tags` are tags on the customer.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        ticketId: z.string().describe("Internal ticket ID (24-char ObjectId)."),
      },
    },
    async ({ companyId, ticketId }) => {
      const ticket = await api.get<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets/${encodeURIComponent(ticketId)}`
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(ticket, null, 2) },
        ],
      };
    }
  );

  server.registerTool(
    "add_ticket_message",
    {
      title: "Add ticket message",
      description:
        "Add a message (reply to customer or internal note) to a ticket. If isInternalNote is false and the project has SMTP configured, the message will be emailed to the customer.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        ticketId: z.string().describe("Internal ticket ID (24-char ObjectId)."),
        bodyHtml: z.string().min(1).describe("Message body (HTML)."),
        body: z.string().optional().describe("Plaintext fallback. Defaults to a stripped version of bodyHtml on the server."),
        isInternalNote: z
          .boolean()
          .optional()
          .describe("If true, the message is an internal note and is NOT emailed to the customer. Default false."),
      },
    },
    async ({ companyId, ticketId, bodyHtml, body, isInternalNote }) => {
      const message = await api.post<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets/${encodeURIComponent(ticketId)}/messages`,
        {
          body: body ?? bodyHtml.replace(/<[^>]+>/g, ""),
          bodyHtml,
          isInternalNote: isInternalNote ?? false,
          hasPendingAttachments: false,
        }
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(message, null, 2) },
        ],
      };
    }
  );

  server.registerTool(
    "set_ticket_status",
    {
      title: "Set ticket status / state",
      description:
        "Move a ticket to a different state (Open, Pending, Resolved, Closed, Merged, Abandoned). " +
        "This posts a system message on the ticket noting the change. Returns the updated ticket.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        ticketId: z.string().describe("Internal ticket ID (24-char ObjectId)."),
        status: z.enum(TICKET_STATUSES).describe("Target state."),
      },
    },
    async ({ companyId, ticketId, status }) => {
      const ticket = await api.patch<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets/${encodeURIComponent(ticketId)}/status`,
        { status }
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(ticket, null, 2) },
        ],
      };
    }
  );

  server.registerTool(
    "set_ticket_priority",
    {
      title: "Set ticket priority",
      description: "Change a ticket's priority (Low, Normal, High, Urgent). Posts a system message noting the change. Returns the updated ticket.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        ticketId: z.string().describe("Internal ticket ID (24-char ObjectId)."),
        priority: z.enum(TICKET_PRIORITIES).describe("Target priority."),
      },
    },
    async ({ companyId, ticketId, priority }) => {
      const ticket = await api.patch<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets/${encodeURIComponent(ticketId)}/priority`,
        { priority }
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(ticket, null, 2) },
        ],
      };
    }
  );

  server.registerTool(
    "assign_ticket",
    {
      title: "Assign / unassign ticket",
      description: "Assign a ticket to a user, or unassign it. Pass a userId to assign; omit userId (or pass null) to leave it unassigned.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        ticketId: z.string().describe("Internal ticket ID (24-char ObjectId)."),
        userId: z.string().nullable().optional().describe("User ID to assign the ticket to. Omit or pass null to unassign."),
      },
    },
    async ({ companyId, ticketId, userId }) => {
      const ticket = await api.patch<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets/${encodeURIComponent(ticketId)}/assign`,
        { userId: userId ?? null }
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(ticket, null, 2) },
        ],
      };
    }
  );

  server.registerTool(
    "link_tickets",
    {
      title: "Link two tickets",
      description:
        "Create a bidirectional link between two tickets (e.g. duplicates or related issues). The source ticket is given " +
        "by its internal ID; the target by its number (e.g. '6') or internal ID. Returns the updated source ticket.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        ticketId: z.string().describe("Source ticket internal ID (24-char ObjectId)."),
        targetTicketId: z.string().describe("Target ticket number (e.g. '6') or internal ID to link."),
      },
    },
    async ({ companyId, ticketId, targetTicketId }) => {
      const ticket = await api.post<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets/${encodeURIComponent(ticketId)}/link`,
        { targetTicketId }
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(ticket, null, 2) },
        ],
      };
    }
  );

  server.registerTool(
    "unlink_tickets",
    {
      title: "Unlink two tickets",
      description: "Remove the link between two tickets. Source by internal ID; target by number or internal ID. Returns the updated source ticket.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        ticketId: z.string().describe("Source ticket internal ID (24-char ObjectId)."),
        targetTicketId: z.string().describe("Target ticket number (e.g. '6') or internal ID to unlink."),
      },
    },
    async ({ companyId, ticketId, targetTicketId }) => {
      const ticket = await api.post<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets/${encodeURIComponent(ticketId)}/unlink`,
        { targetTicketId }
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(ticket, null, 2) },
        ],
      };
    }
  );

  server.registerTool(
    "merge_ticket",
    {
      title: "Merge one ticket into another",
      description:
        "Merge the source ticket into a target ticket. The source (given by internal ID) is merged into the target " +
        "(given by number or internal ID). Use for consolidating duplicate tickets. Returns the updated source ticket.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        ticketId: z.string().describe("Source ticket internal ID (24-char ObjectId) — the ticket being merged away."),
        targetTicketId: z.string().describe("Target ticket number (e.g. '6') or internal ID to merge into."),
      },
    },
    async ({ companyId, ticketId, targetTicketId }) => {
      const ticket = await api.post<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets/${encodeURIComponent(ticketId)}/merge`,
        { targetTicketId }
      );
      return {
        content: [
          { type: "text" as const, text: JSON.stringify(ticket, null, 2) },
        ],
      };
    }
  );

  server.registerTool(
    "get_ticket_draft",
    {
      title: "Get ticket draft",
      description:
        "Read the caller's saved reply draft on a ticket (the unsent text in the ticket's reply composer). " +
        "Drafts are per-user: this returns the draft belonging to the user the token is for. Returns {exists:false} if none.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        ticketId: z.string().describe("Internal ticket ID (24-char ObjectId)."),
      },
    },
    async ({ companyId, ticketId }) => {
      const draft = await api.get<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets/${encodeURIComponent(ticketId)}/draft`
      );
      return { content: [{ type: "text" as const, text: JSON.stringify(draft, null, 2) }] };
    }
  );

  server.registerTool(
    "set_ticket_draft",
    {
      title: "Set ticket draft",
      description:
        "Write (or overwrite) the caller's reply draft on a ticket WITHOUT sending anything. The text appears pre-filled " +
        "in the ticket's reply composer the next time the user opens the ticket, so they can review, edit and send it themselves. " +
        "Use this instead of add_ticket_message when the user wants to review a reply before it goes to the customer. " +
        "Give `body` as plain text (blank lines separate paragraphs) or `bodyHtml` as simple HTML (<p>, <br>, <strong>, <em>, <a>, <ul>/<li>). " +
        "Replaces any existing draft. Note: if the ticket is already open in a browser tab, that tab won't show the new draft until it's reloaded, " +
        "and its auto-save may overwrite it if the user types there first.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        ticketId: z.string().describe("Internal ticket ID (24-char ObjectId)."),
        body: z.string().optional().describe("Draft text as plain text. Blank lines become paragraph breaks. Required unless bodyHtml is given."),
        bodyHtml: z.string().optional().describe("Draft as HTML. If given, used as-is for the composer; `body` then serves as the plaintext fallback."),
        isInternalNote: z
          .boolean()
          .optional()
          .describe("If true, the composer opens in internal-note mode instead of reply-to-customer mode. Default false."),
      },
    },
    async ({ companyId, ticketId, body, bodyHtml, isInternalNote }) => {
      if (!body?.trim() && !bodyHtml?.trim()) {
        throw new Error("Provide `body` or `bodyHtml` with the draft text. Use clear_ticket_draft to remove a draft.");
      }
      const html = bodyHtml?.trim() ? bodyHtml : plainTextToHtml(body!);
      const plain = body?.trim() ? body : htmlToPlainText(bodyHtml!);
      await api.put<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets/${encodeURIComponent(ticketId)}/draft`,
        { body: plain, bodyHtml: html, isInternalNote: isInternalNote ?? false, isAiDraft: true }
      );
      return {
        content: [
          {
            type: "text" as const,
            text: JSON.stringify(
              { saved: true, ticketId, isInternalNote: isInternalNote ?? false, body: plain },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.registerTool(
    "clear_ticket_draft",
    {
      title: "Clear ticket draft",
      description: "Delete the caller's saved reply draft on a ticket. Does nothing if there is no draft.",
      inputSchema: {
        companyId: z.string().describe("Zip Station company ID."),
        ticketId: z.string().describe("Internal ticket ID (24-char ObjectId)."),
      },
    },
    async ({ companyId, ticketId }) => {
      await api.delete<unknown>(
        `/api/v1/companies/${encodeURIComponent(companyId)}/tickets/${encodeURIComponent(ticketId)}/draft`
      );
      return { content: [{ type: "text" as const, text: JSON.stringify({ cleared: true, ticketId }) }] };
    }
  );
}
