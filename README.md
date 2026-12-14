# Salman AI

A ChatGPT-style chat website with animations.

## Features

- Answers from Claude, streamed word by word
- Google search with numbered citations and source links (needs a Serper key)
- Upload images, PDFs and text or code files. Paste images or drag and drop them
- Voice input (microphone) and answers read aloud, in English, Urdu, Hindi, Arabic and more
- Image creation with a "Create image" button (needs an OpenAI key)
- Login with email and password, plus optional Google sign-in, and chats that sync across devices (needs a free Supabase project)
- Light and dark theme, works on phones

Every key is optional except the first. A feature without its key switches itself off and hides its button.

## Files

- `index.html` the whole chat page
- `api/chat.js` answers, Google search, file reading
- `api/image.js` image creation
- `api/config.js` tells the page which features are on
- `lib/auth.js` checks that the person is signed in
- `supabase-setup.sql` creates the table that stores chats
- `vercel.json`, `package.json` hosting settings (no need to edit)

## Keys you need

| Feature | Where to get it | Environment variable |
|---|---|---|
| Chat (required) | console.anthropic.com, add credit, API keys | `ANTHROPIC_API_KEY` |
| Google search | serper.dev, free account | `SERPER_API_KEY` |
| Image creation | platform.openai.com, add credit, API keys | `OPENAI_API_KEY` |
| Login | supabase.com, free project (see below) | `SUPABASE_URL`, `SUPABASE_ANON_KEY` |

Claude cannot draw pictures, so image creation uses OpenAI. Image creation may ask you to verify your OpenAI organisation once, in the OpenAI settings, before it works.

## Set up login (Supabase)

1. Create a free project at supabase.com.
2. Open **SQL Editor, New query**, paste everything from `supabase-setup.sql` and click **Run**.
3. Open **Project Settings, API**. Copy the **Project URL** into `SUPABASE_URL` and the **anon public** key into `SUPABASE_ANON_KEY`.
4. Open **Authentication, URL Configuration**. Set **Site URL** to your final website address, for example `https://salman-ai.vercel.app`. Add the same address under **Redirect URLs**.
5. Optional, Google sign-in: in **Authentication, Providers** turn on Google and follow the steps shown there. Then add the variable `ENABLE_GOOGLE_LOGIN` with the value `true`.
6. Optional, only let certain people in: add `ALLOWED_EMAILS` with a comma separated list, for example `me@gmail.com,friend@gmail.com`.

New accounts get a confirmation email first. If you do not want that, turn off **Confirm email** under Authentication, Providers, Email.

## Put it online with Vercel

1. Create a free account at github.com and make a new repository, for example `salman-ai`.
2. Click **uploading an existing file**, upload everything from this folder (keep the `api` and `lib` folders) and click **Commit changes**.
3. Go to vercel.com, choose **Continue with GitHub**, then **Add New, Project**, and import the repository.
4. Open **Environment Variables** and add the keys from the table above.
5. Click **Deploy**. In about a minute you get a link like `salman-ai.vercel.app`.

After you add or change a variable later, open the project, go to **Deployments** and redeploy.

## Good to know

- Opening `index.html` by double-clicking shows the design only. Chatting works on the deployed site, because the keys live on the server.
- Without login, anyone with your link can use the chat and you pay for every message. Turn login on, set `ALLOWED_EMAILS`, and set a monthly spending limit in the Anthropic and OpenAI consoles.
- Files: images are shrunk before sending. PDFs up to about 2.4 MB, text files up to about 400 KB, up to 5 files per message.
- Voice input needs a browser with speech recognition (Chrome, Edge, Safari). Firefox does not have it, so the microphone button is hidden there.
- Generated images and attached files are not stored in your account. After a reload you see a smaller preview of a created image.
- Change the AI model with the optional `ANTHROPIC_MODEL` variable, and the image model with `OPENAI_IMAGE_MODEL`.
