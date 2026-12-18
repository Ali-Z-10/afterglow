// Friends board. Fill both in after creating a free Supabase project (see server/SETUP.md).
// The "publishable" (anon) key is meant to be public. Never put a secret or service key here.
window.AG_CONFIG = { supabaseUrl: "https://wiwtyphlyfytyabulicp.supabase.co", supabaseKey: "sb_publishable_YNRv77FL4I3RyyTSkZ6dGA_qcNKtt8l" };
// Bot check on sign-in: the Turnstile SITE key (public). Empty means no check.
window.AG_CONFIG.turnstileSiteKey = "";
// Music (YouTube). The Google client ID is public by design (no secret). Leave empty and the public site shows no Music button.
Object.assign(window.AG_CONFIG, { googleClientId: "" });
// Shared Claude server (supabase/functions/claude). Turn on only after the steps in server/shared/SETUP.md.
window.AG_CONFIG.sharedClaude = false;
