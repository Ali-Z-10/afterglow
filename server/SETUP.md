# Setting up the two optional backends

The site works without these: focus sessions, stars, streaks, courses made from a list and logging paper practice.

## Claude features (quizzes, photo marking, course from files)

1. Make a free account at cloudflare.com, then Workers & Pages, Create, "Hello World" Worker.
2. Edit code, paste all of `worker.js`, Deploy.
3. In the Worker's Settings, Variables and Secrets, add two secrets:
   - `ANTHROPIC_API_KEY`: a key from console.anthropic.com
   - `ACCESS_CODE`: any long phrase you make up
4. In the Anthropic console, set a monthly spend limit.
5. On the site, open Courses, "Claude on this site", paste the Worker address and your access code.

The default model is `claude-haiku-5-5`. Add a `MODEL` variable to change it.
Anyone who has your access code can spend your money, so don't share it.

## Friends board

1. Make a free project at supabase.com.
2. SQL Editor, paste all of `leaderboard.sql`, Run.
3. Project Settings, API: copy the project URL and the publishable (anon) key into `config.js`.
   Never use the secret or service_role key.

Friends then open the site, tap Join, and swap friend codes.

## Weekly challenges (Focus, Together)

After `setup-database.sql`, paste all of `growth.sql` into the SQL Editor and Run. It adds a closed table of challenge groups and
the functions for them. Challenges count plain focus hours. (It also holds an unused school board; the page doesn't use it.)
Safe to run again. The live page keeps working before and after it is run.
