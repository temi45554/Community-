# Community Giveaway

## Local setup

1. Copy `.env.example` to `.env`.
2. Add the Supabase URL, service role key, and Brevo settings.
3. Run `supabase.sql` in the Supabase SQL editor.
4. Create a public Supabase Storage bucket named `submission-pictures`.
5. Run `npm.cmd install`.
6. Run `npm start`.

## Render

Push this repository to GitHub, create a Render Web Service, and select the repository. Add the environment variables listed in `render.yaml`. Set `SITE_URL` to the final Render URL.

## Netlify

Push this repository to GitHub and import it in Netlify. The included `netlify.toml` and `netlify/functions/api.js` serve the Express API as a Netlify Function. Add the same environment variables in Netlify Site configuration.

## GitHub Pages

GitHub Pages can host only the static files. Supabase and Brevo API routes require Render or Netlify.
