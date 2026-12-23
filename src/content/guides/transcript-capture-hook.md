---
title: Capture conversation transcript at runtime
slug: transcript-capture-hook
solution: msftcat_ITSupportTranscriptDemo
---
Capture conversation context at runtime and pass it to the next step in a business process. This sample demonstrates a reusable pattern for Copilot Studio agents powered by the **Microsoft Copilot harness**: a **Pre tool use** hook retrieves available conversation messages from Azure Application Insights and supplies them to a selected tool before it executes.

The included IT support scenario illustrates this pattern by attaching the conversation snapshot to a simulated support ticket. The same approach can be adapted to other use cases where an agent needs to pass conversation context into a request, record, or handoff while the conversation is still in progress.

**Supported channel: Microsoft 365 Copilot only. The Microsoft Teams channel is not supported.**

## Example Scenarios

- **Customer service escalation:** Include the discussion with an escalation so a human representative has context without asking the customer to repeat everything.
- **Sales handoff:** Attach the conversation to a CRM lead or opportunity, preserving requirements, questions, and preferences.
- **Employee service requests:** Include relevant discussion when submitting an HR, facilities, or procurement request.
- **Bug reports and product feedback:** Attach the conversation describing the problem, reproduction steps, and troubleshooting already attempted.
- **Approval requests:** Provide the discussion supporting a purchase, exception, or access request for the approver's review.
- **Service bookings:** Pass the conversation alongside a booking or work order so the service team understands the customer's requirements.

## Included Assets

| Asset | Purpose |
| --- | --- |
| **IT Support Transcript Demo** agent | Provides IT troubleshooting and invokes **log-support-ticket** when the user explicitly requests a ticket or another submission attempt. |
| **log-support-ticket** skill | Instructs the agent to prepare ticket details from the conversation, call **Log ticket** once without further intake questions, and report the returned result. |
| **Log ticket** tool | Exposes **IT Support - Log ticket** to the agent, accepting a title, description, and optional transcript and conversation ID. |
| **Attach available transcript** hook | Runs only before **Log ticket**. Invokes **Capture transcript before ticket** with the proposed tool inputs and platform-provided conversation metadata. |
| **Capture transcript before ticket** workflow | Queries available user and assistant messages in Application Insights for the conversation. Returns updated tool inputs that preserve the ticket details and add the available transcript and conversation ID. |
| **IT Support - Log ticket** workflow | Returns the ticket ID, status, and whether a conversation transcript was included. Ticket creation is simulated in this sample. |
| **Azure Monitor Logs** connection reference | Links the capture workflow to an Azure Monitor Logs connection authorized to query the configured Application Insights resource. |

## How It Works

1. When you ask to log a ticket, **log-support-ticket** uses the details you've already shared. No follow-up questions or confirmation are needed.
2. The hook waits five seconds, then checks Application Insights for messages from your conversation. It checks again every two seconds until it finds messages or reaches 30 seconds total. A query already in progress may finish later.
3. The hook passes the conversation ID and a JSON transcript to **Log ticket**, which returns a `DEMO-...` ID with `Simulated` status.

If the transcript is unavailable or exceeds 500 rows or 100,000 characters, the ticket proceeds without it. `transcriptAttached: true` means a transcript was included, not that it's complete. Treat transcript text as untrusted data.

## Example Result

The capture action returns available text rows with `Timestamp`, `Role`, `Content`, `ConversationId`, and `TraceId`:

![Full screenshot of the capture workflow run and conversation query outputs](https://raw.githubusercontent.com/PetrosFeleskouras/copilot-studio-gallery/6741ff43a99e28ba65432b96342552a42d1b4dd3/submissions/transcript-capture-hook/screenshots/transcript-result.png)

## Prerequisites

- A target Copilot Studio environment that supports Microsoft Copilot-harness agents, agent skills, modern workflows, and Pre tool use hooks. These capabilities are subject to preview availability and licensing.
- Environment-level Application Insights export configured for the target environment. Export configuration is external to this solution; importing the solution does not provision Azure resources or enable telemetry.
- An Application Insights resource receiving the target environment's `dependencies` telemetry and an Azure Monitor Logs connection with least-privilege permission to query that resource.
- Permission to import unmanaged solutions and configure/publish the imported agent and workflows.

See [environment-level telemetry setup and limitations](https://learn.microsoft.com/en-us/microsoft-copilot-studio/advanced-environment-level-agent-telemetry) and [hooks documentation](https://learn.microsoft.com/en-us/microsoft-copilot-studio/agents-experience/hooks-overview).

## Set Up the Solution

> **Configure before publishing.** Both workflows are imported as drafts, automatic agent publication is off, and the Azure resource and query-scope values are nonfunctional placeholders. The ticket tool is a simulation: it never writes to a real ticketing system. Review the solution and its data access before importing it.

Import **Transcript Capture at Runtime** into your target environment and bind the Azure Monitor Logs connection reference to an approved connection. After importing:

1. Publish **IT Support - Log ticket**.
2. In **Capture transcript before ticket**, open **Poll for telemetry > Run query and list results**:
	- Select your Azure subscription, resource group, and Application Insights resource. Keep **Resource type** set to **Application Insights** and **Time range type** set to `3`.
	- Replace `REPLACE_WITH_ENVIRONMENT_ID` in the query with your Power Platform environment ID. Save and **publish the flow**.
	- After publishing or editing the flow, open `https://make.powerautomate.com/environments/[EnvID]/flows/[FlowID]/details`. Replace `[EnvID]` with your environment ID and `[FlowID]` with the capture flow's ID. Under **Run-only user > Edit > Connections Used > Azure Monitor Logs**, verify that **Use this connection...** points to the approved connection.
3. Publish **IT Support Transcript Demo** to **Microsoft 365 Copilot**, granting access only to the intended users.
4. Chat with the agent, discuss an issue, and ask it to log a ticket. Open **Capture transcript before ticket > Activity**, select the run, and inspect **Run query and list results > Outputs > body > value**.

## Limitations and Safety

- **Best-effort transcript.** The source is asynchronous Application Insights telemetry, not a live-transcript API. Messages may be delayed, missing, truncated, or out of chat order. Do not treat the snapshot as a complete audit record.
- **Demo only.** No real ticket backend or durable archive is included. Missing transcript data does not block the simulated ticket.
- **Privacy and access.** Captured messages may contain personal or confidential information. Limit access to Application Insights and workflow run history to authorized users, and apply your organization's retention policies.
