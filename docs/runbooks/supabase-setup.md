# Supabase setup (one project per installation)

1. Create a project on supabase.com (region close to the customers, a strong database password kept in a password manager).
2. **Authentication → Providers → Email**: keep "Confirm email" **on**. The API links a team invitation to the account with the same e-mail address, so an unconfirmed address must never be able to sign in.
3. **Authentication → Providers**: turn Google on later if wanted (customers).
4. Collect, from **Project Settings**:
   - Project URL → `SUPABASE_URL`
   - Database → Connection string, *Transaction pooler* (port 6543) → `DATABASE_URL`
   - Database → Connection string, *Direct connection* (port 5432) → `DIRECT_URL`
5. Put these values in the Render service environment (and in a local `.env`). Never in the repository.
6. Run the migrations once against the project: `pnpm prisma migrate deploy` with `DIRECT_URL` set.
7. Set `BOOTSTRAP_OWNER_EMAIL` to the merchant's e-mail, sign up with it in the dashboard, then **remove the variable**: the first owner is created at the first sign-in, and invitations (Dashboard → Équipe) are used afterwards.

The service-role key and the anon key are not needed by the API. Do not copy them anywhere.
