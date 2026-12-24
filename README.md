# FunBx

FunBx lets you watch YouTube videos, upload your own videos, and play games in the browser. Sign in with Google or with your email and password to keep a watch history, like or save videos, and follow channels.

The home feed uses recent watches and likes to suggest videos. Visitors can browse popular videos, search YouTube, and explore trending videos and games. The app supports light and dark themes, installation as a progressive web app, and optional push notifications.

## Run FunBx locally

Use Node.js 26 and npm to match the dependency checks in GitHub Actions. Run these steps from the repository root.

1. Install the dependencies from the lockfile.

   ```sh
   npm ci
   ```

2. Create `.env.local` using the [configuration below](#configuration). For the home feed, set the Firebase web app values and at least one YouTube Data API key.
3. To sign in and use the library, enable the sign-in providers in Firebase Authentication, [configure Firebase Admin and Supabase](#sessions-and-user-data), and [create the database tables](#set-up-supabase).
4. Start the development server.

   ```sh
   npm run dev
   ```

5. Open [localhost:3000](http://localhost:3000). To check that the server responds, open [the health route](http://localhost:3000/api/health). It returns `{"status":"ok"}` without checking external services.

## Configuration

Copy the variables for the features you need into `.env.local`. Keep this file out of version control. Next.js exposes values prefixed with `NEXT_PUBLIC_` to the browser. Keep service credentials and private keys on the server.

### Video discovery and sign-in

Use the configuration from your Firebase web app. Enable Email/Password, Google, or both in Firebase Authentication. For Google sign-in, add your local or deployed hostname to the authorized domains.

```dotenv
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=

YOUTUBE_API_KEY=
# Optional fallback keys for quota errors
YOUTUBE_API_KEY2=
YOUTUBE_API_KEY3=
```

Enable YouTube Data API v3 for the project that supplies the key. If the feed is empty, check the key, quota, and network access to the API.

### Sessions and user data

Use a service account from the same Firebase project as the web app. Copy `project_id`, `client_email`, and `private_key` into the corresponding Admin variables. Keep the `BEGIN PRIVATE KEY` and `END PRIVATE KEY` lines. For a single-line value in `.env.local`, use literal `\n` sequences between lines.

Use the project URL and service role key from the same Supabase project.

```dotenv
FIREBASE_ADMIN_PROJECT_ID=
FIREBASE_ADMIN_CLIENT_EMAIL=
FIREBASE_ADMIN_PRIVATE_KEY=
NEXT_PUBLIC_SUPABASE_URL=
SUPABASE_SERVICE_ROLE_KEY=
```

On Vercel, set the variables for each deployment environment and redeploy after changes. Firebase Admin reads its credentials when an authentication operation needs them. If sign-in fails after a successful build, check all three Admin values in the affected environment.

### Set up Supabase

Use a fresh development database with `uuid_generate_v4()` available from the `uuid-ossp` extension. Run the SQL files in the Supabase SQL Editor in this order.

1. [User profiles](lib/migrations/01_users.sql)
2. [Uploads, history, likes, saves, and subscriptions](lib/migrations/02_users_interactions.sql)
3. [Search cache](lib/migrations/03_search_cache.sql)
4. [Password reset codes](lib/migrations/03_password_reset_otps.sql)

The scripts create triggers and change access policies. Review them before applying them to an existing database. The user and password reset scripts disable row-level security on their tables. Review grants and access controls before using real user data.

### Optional features

| Feature | Configuration |
| --- | --- |
| Video uploads | Set `NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, and `CLOUDINARY_API_SECRET` for the same Cloudinary account. |
| Password reset | Set `PASSWORD_RESET_OTP_SECRET` and `RESEND_API_KEY`. The [email sender](lib/server/passwordResetOtp.js) must be authorized in Resend. |
| Push notifications | Set `AUTHOR_EMAIL` to a contact address. Use a matching Web Push key pair for `NEXT_PUBLIC_VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY`. |
| Games | Set `GAMEPIX_SID` to your GamePix publisher ID. The default is `1`. |

## Development commands

| Command | Purpose |
| --- | --- |
| `npm run dev` | Run the development server. |
| `npm run lint` | Check the project with ESLint. |
| `npm run build` | Create a production build. |
| `npm start` | Build and serve the production app locally. This command runs the build itself. |
| `node --test .github/scripts/dependabot-policy.test.cjs` | Test the dependency policy with simulated GitHub and registry responses. |

## Project structure

FunBx uses Next.js 16 App Router and React 19. The [route group](app/(pages)) organizes pages without adding a URL segment. The [root layout](app/layout.js) sets up the app shell and [providers](providers/index.js).

- **Pages and data.** Routes in [app](app) render interactive views from [components/feature](components/feature). Server code in [lib/server](lib/server) loads data. Route handlers in [app/api](app/api) handle browser requests, uploads, session cookies, and external integrations.
- **Video library.** Protected pages verify the Firebase session and load the signed-in user's data. [Library loaders](lib/server/protectedData.js) populate the TanStack Query cache with likes and saves so cards can reuse them. [Server actions](lib/server/protectedActions.js) handle changes and refresh affected pages.
- **Client behavior.** [Query hooks](hooks/useQueries.js) handle feed personalization, search, and video actions. [Authenticated requests](lib/client/authRequests.js) get a current Firebase token and retry a 401 once. [Zustand stores](store) track authentication, playback, and UI state.
- **Interface.** Shared components live in [components/global](components/global). [UI primitives](components/ui) use Radix UI and Tailwind CSS. Routes with custom loading states have a `loading.js` file alongside `page.js`.
- **Installation and notifications.** See [features/pwa](features/pwa) and the [service worker](public/sw.js).

The app integrates Sentry, Vercel Analytics, and Vercel Speed Insights. For security updates and failed dependency checks, see the [Dependabot guide](.github/DEPENDENCY_UPDATES.md).

## License

[MIT License](LICENSE)
