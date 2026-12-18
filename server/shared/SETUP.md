# Shared Claude server: what Ali does

Nothing here is live yet. `sharedClaude` in `config.js` is `false`, so the site behaves as before.

1. **Database.** Supabase dashboard > SQL Editor: paste all of `server/shared/credits.sql` and Run.
2. **Key.** At console.anthropic.com create an API key and set a monthly spend limit there too.
3. **Secret.** Supabase > Edge Functions > Secrets: add `ANTHROPIC_API_KEY`. Never put the key in a file or a chat.
   Optional secrets: `MODEL` (default claude-haiku-5-5), `ALLOWED_ORIGINS` (default https://ali-z-10.github.io).
4. **Deploy** the function named `claude` with JWT verification off:
   `supabase functions deploy claude --no-verify-jwt`
   (the function checks the sign-in itself).
5. **Test** while signed in: set `sharedClaude: true` in a local copy, serve it, add the local origin to
   `ALLOWED_ORIGINS`, make one quiz, and check the row in `ag_ai_calls`.
6. **Go live.** Set `window.AG_CONFIG.sharedClaude = true` in `config.js`, commit, push.

## Changing limits (SQL editor)

    update ag_ai_settings set cap_usd = 3.00 where id = 1;          -- everyone's cap
    update ag_ai_settings set month_limit_usd = 30 where id = 1;    -- whole pool, per month
    update ag_ai_settings set paused = true where id = 1;           -- stop all calls now

One person's cap: set `cap_usd` on their row in `ag_ai_accounts` (`who` is the SHA-256 of their
lower-case email; the row appears after their first call).

Students see credits only: one credit is $0.002, so $1.50 is 750 credits.

## Check the code

    python server/shared/test.py
