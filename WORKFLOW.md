# Team Development & Git Workflow

## 1. Branching Strategy
* `main` is protected: No direct commits are permitted, including hotfixes. All changes must arrive via approved Pull Requests (PRs).
* Create branches off `main` using descriptive prefixes:
  * `feature/<feature-name>` (e.g., `feature/login-screen`, `feature/gemini-api`)
  * `fix/<bug-name>` (e.g., `fix/jwt-auth-header`)
  * `chore/<task-name>` (e.g., `chore/update-dependencies`)
  * `docs/<topic>` (e.g., `docs/update-readme`)
* Urgent fixes still go through a `fix/` branch and PR. Ask a teammate for a quick review rather than pushing to `main`.

## 2. Commit Message Conventions
Write imperative commit summaries with a type prefix:
* `feat: add Google OAuth login button with Firebase`
* `fix: correct foreign key cascade on user library delete`
* `refactor: extract Zod schema for recommendation request`
* `docs: add database setup steps to README`
* `test: add unit tests for difficulty ranking`

## 3. Pull Request (PR) Rules
1. **Branch Freshness:** Before opening a PR, rebase or merge the latest `main` into your feature branch.
2. **Review Requirement:** At least one team member must review and approve the PR before merging.
3. **Pre-merge Checklist:** Until automated CI is set up, the author confirms in the PR description that:
   * The backend type-checks (`cd backend && npx tsc --noEmit`)
   * The frontend type-checks (`cd frontend && npx tsc --noEmit`)
   * The app starts and the changed feature was tested manually
   * Any automated tests pass (once the test suite is merged into `main`)
   * If the PR changes the database: it adds a new numbered migration (never edits an applied one), updates `schema.sql` to match, and `npm run test:migrations` passes
4. **Merge Style:** Use **Squash and Merge** to keep the `main` history clean and linear.
5. **Branch Cleanup:** Delete the feature branch immediately after merging.
6. **Database Migrations After Merging:** When a merged PR adds a migration, run `npm run migrate` against the shared TiDB database (and tell the team so they can run it on their own databases).

## 4. Secrets
* Never commit `.env` files, API keys or Firebase service account files. Use the `.env.example` templates in `backend/` and `frontend/`.
* If a secret is committed by accident, **rotate the key immediately**. Removing it in a later commit doesn't remove it from Git history.
