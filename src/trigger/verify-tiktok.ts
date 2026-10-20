import { task } from "@trigger.dev/sdk";
import { withOrg } from "../../lib/db/worker";
import {
  CAPABILITIES,
  isProvider,
  UUID,
  type Provider,
} from "../../lib/tiktok/model";
import {
  exchangeCode,
  refreshToken,
  verifyAccess,
  TikTokError,
  type Token,
} from "../../lib/tiktok/api";

type Payload = { orgId: string; provider: Provider; attemptId: string };
export const verifyTikTok = task({
  id: "verify-tiktok",
  maxDuration: 120,
  concurrency: { perKey: 1 },
  // Authorization codes are single-use. Never auto-retry an ambiguous token exchange.
  retry: { maxAttempts: 1 },
  run: async ({ orgId, provider, attemptId }: Payload) => {
    if (!UUID.test(orgId) || !UUID.test(attemptId) || !isProvider(provider))
      throw new Error("Invalid connection request");
    try {
      return await withOrg(orgId, async (tx) => {
        await tx`select pg_advisory_xact_lock(hashtextextended(${orgId + provider}, 0))`;
        const [grant] =
          await tx`select active_attempt from public.tiktok_grants where provider=${provider} for update`;
        if (grant?.active_attempt !== attemptId) return { stale: true };
        try {
          const [code] =
            await tx`select private.tiktok_job_secret(${orgId}::uuid,${provider},${attemptId}::uuid,'code') as value`;
          const [saved] =
            await tx`select private.tiktok_job_secret(${orgId}::uuid,${provider},${attemptId}::uuid,'token') as value`;
          // A reconnect must exchange its new code; an expired queued code must not
          // silently verify a different, older credential.
          let token: Token;
          if (code?.value) token = await exchangeCode(provider, code.value);
          else if (saved?.value) token = JSON.parse(saved.value) as Token;
          else throw new TikTokError("authorization");
          token = await refreshToken(provider, token);
          // Save refreshed/issued tokens before checking optional permissions, so a
          // missing affiliate scope doesn't throw away an otherwise valid shop grant.
          await tx`select private.save_tiktok_token(${orgId}::uuid,${provider},${attemptId}::uuid,${JSON.stringify(token)})`;
          const results = await verifyAccess(provider, token);
          for (const result of results) {
            await tx`update public.tiktok_connections set status=${result.status},account_names=${result.accountNames},error_code=${result.errorCode},checked_at=now()
            where capability=${result.capability}`;
          }
          return {
            verified: results
              .filter((r) => r.status === "connected")
              .map((r) => r.capability),
          };
        } catch (error) {
          const reason =
            error instanceof TikTokError ? error.reason : "unavailable";
          for (const cap of CAPABILITIES.filter(
            (c) => c.provider === provider,
          )) {
            await tx`update public.tiktok_connections set status='needs_attention',error_code=${reason},account_names='{}',checked_at=now() where capability=${cap.key}`;
          }
          // No raw exception can reach Trigger's automatic error recorder.
          return { verified: [], reason };
        }
      });
    } catch {
      throw new Error(
        "TikTok verification could not finish. Reconnect or check access again.",
      );
    }
  },
});
