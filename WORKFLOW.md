# Team Development & Git Workflow

## 1. Branching Strategy
* `main` is protected: No direct commits are permitted. All changes must arrive via approved Pull Requests (PRs).
* Create branches off `main` using descriptive prefixes:
  * `feature/<feature-name>` (e.g., `feature/login-screen`, `feature/gemini-api`)
  * `fix/<bug-name>` (e.g., `fix/jwt-auth-header`)
  * `chore/<task-name>` (e.g., `chore/setup-prisma-schema`)

## 2. Commit Message Conventions
Write imperative commit summaries:
* `feat: add Google OAuth login button with Firebase`
* `fix: correct foreign key cascade on user library delete`
* `refactor: extract Zod schema for recommendation request`

## 3. Pull Request (PR) Rules
1. **Branch Freshness:** Before opening a PR, rebase or merge the latest `main` into your feature branch.
2. **Review Requirement:** At least one team member must review and approve the PR before merging.
3. **Automated Checks:** Code must build and pass lint/type checks without errors.
4. **Merge Style:** Use **Squash and Merge** to keep the `main` history clean and linear.
5. **Branch Cleanup:** Delete the feature branch immediately after merging.
