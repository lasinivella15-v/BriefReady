export default function PrivacyNoticePage() {
  return (
    <article className="mx-auto w-full max-w-4xl px-5 py-10 sm:px-8 sm:py-14">
      <header className="mb-8">
        <p className="br-eyebrow">Your information</p>
        <h1 className="br-page-title mt-2">Privacy Notice</h1>
        <p className="br-output-section-description mt-3 max-w-3xl">
          This notice describes what BriefReady processes and stores when you
          use it. It is based on the current application; the administrator of
          the instance you use controls its hosting and stored database.
        </p>
      </header>

      <div className="space-y-5">
        <section className="br-card p-5 sm:p-7" aria-labelledby="privacy-info">
          <h2 id="privacy-info" className="br-card-title">
            Information you provide
          </h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-[var(--br-color-text)]">
            <li>
              Your email address and password when you create an account or
              sign in.
            </li>
            <li>
              The project request you submit, together with the generated
              analysis, requirement edits, review decisions, and deliverable
              checklist updates.
            </li>
            <li>
              Collaboration information, such as an optional invitee email,
              client clarification answers, review status, and notes you add.
            </li>
          </ul>
        </section>

        <section className="br-card p-5 sm:p-7" aria-labelledby="privacy-processing">
          <h2 id="privacy-processing" className="br-card-title">
            How analysis works
          </h2>
          <p className="mt-3 text-sm leading-6 text-[var(--br-color-text)]">
            When you request an analysis, BriefReady sends the original project
            request from its backend to Google Gemini to produce structured
            requirements and related analysis. The request and returned
            analysis are saved in BriefReady so you can review them later.
            BriefReady uses the Gemini API with <code>store: false</code> for
            the interaction. This setting does not guarantee Google’s
            retention or other handling practices; those are governed by
            Google’s policies.
          </p>
          <p className="mt-3 text-sm leading-6 text-[var(--br-color-text)]">
            When you create an account, BriefReady checks the new password
            against the Have I Been Pwned Pwned Passwords range service. The
            check sends only the first five characters of a locally calculated
            SHA-1 hash; the password and complete hash are not sent. BriefReady
            compares the returned suffix locally.
          </p>
        </section>

        <section className="br-card p-5 sm:p-7" aria-labelledby="privacy-storage">
          <h2 id="privacy-storage" className="br-card-title">
            What BriefReady stores
          </h2>
          <p className="mt-3 text-sm leading-6 text-[var(--br-color-text)]">
            The backend stores account and project data in SQLite. Account
            records include your email address and an Argon2id password hash,
            not your plain-text password. Session tokens are stored as hashes.
          </p>
          <p className="mt-3 text-sm leading-6 text-[var(--br-color-text)]">
            Project records include the original request, analysis results,
            edits and review history, checklist states, collaboration
            invitations, submitted answers and review notes, and in-app
            notifications. These records are associated with the account that
            owns the analysis.
          </p>
          <p className="mt-3 text-sm leading-6 text-[var(--br-color-text)]">
            BriefReady uses a session cookie to keep you signed in and saves
            your theme choice in your browser’s local storage. The production
            session cookie is configured as HttpOnly, SameSite=Lax, and Secure.
          </p>
          <p className="mt-3 text-sm leading-6 text-[var(--br-color-text)]">
            To limit sign-in attempts, the backend hashes client network
            addresses and submitted email addresses for in-memory rate-limit
            buckets. Raw addresses and email values are not stored in those
            buckets.
          </p>
        </section>

        <section className="br-card p-5 sm:p-7" aria-labelledby="privacy-sharing">
          <h2 id="privacy-sharing" className="br-card-title">
            Services that may process information
          </h2>
          <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-[var(--br-color-text)]">
            <li>
              Google Gemini receives project request text to generate an
              analysis.
            </li>
            <li>
              The Pwned Passwords service receives the five-character hash
              prefix used for the password safety check.
            </li>
            <li>
              Vercel and Railway provide the configured frontend and backend
              hosting. Their systems process data as part of delivering and
              operating the service.
            </li>
          </ul>
          <p className="mt-3 text-sm leading-6 text-[var(--br-color-text)]">
            For information about a provider’s own handling of data, consult
            that provider’s terms and privacy information. Do not submit
            confidential information unless you are authorized to share it
            with these services.
          </p>
        </section>

        <section className="br-card p-5 sm:p-7" aria-labelledby="privacy-retention">
          <h2 id="privacy-retention" className="br-card-title">
            Retention and deletion
          </h2>
          <p className="mt-3 text-sm leading-6 text-[var(--br-color-text)]">
            The application does not define a general retention period and
            does not provide a self-service option to delete an account or
            saved analysis. Account and project records remain in the
            database until the instance administrator removes or manages
            them. The application cannot describe how that administrator
            handles any separate backups.
          </p>
          <p className="mt-3 text-sm leading-6 text-[var(--br-color-text)]">
            You can sign out to revoke your current session. Sessions expire
            after seven days; expired or revoked session records are cleaned
            during server startup. A client invitation can expire or be
            revoked, which disables its link but does not delete the
            invitation or any submitted answers.
          </p>
        </section>

        <section className="br-card p-5 sm:p-7" aria-labelledby="privacy-security">
          <h2 id="privacy-security" className="br-card-title">
            Security and its limits
          </h2>
          <p className="mt-3 text-sm leading-6 text-[var(--br-color-text)]">
            The application hashes passwords with Argon2id, stores session
            tokens as hashes, and uses rate limits on sign-in attempts.
            Owner-facing account and analysis access is authenticated and
            scoped to the owning account. Clients can access limited
            clarification-portal functionality through valid invitation
            links. Production configuration requires an HTTPS client origin
            and marks session cookies Secure.
          </p>
          <p className="mt-3 text-sm leading-6 text-[var(--br-color-text)]">
            These measures reduce risk but cannot guarantee that information
            will never be exposed. The application does not implement
            encryption at rest for the SQLite database. Protection of the
            hosting account, storage, and any backups also depends on the
            instance administrator’s configuration.
          </p>
        </section>

        <section className="br-card p-5 sm:p-7" aria-labelledby="privacy-contact">
          <h2 id="privacy-contact" className="br-card-title">
            Privacy questions
          </h2>
          <p className="mt-3 text-sm leading-6 text-[var(--br-color-text)]">
            For privacy-related questions or concerns, please contact the
            administrator who provided you access to BriefReady. No dedicated
            project privacy contact is currently published.
          </p>
        </section>
      </div>
    </article>
  );
}
