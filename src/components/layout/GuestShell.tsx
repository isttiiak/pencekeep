import { Link, Outlet } from '@tanstack/react-router'
import ConfirmDialog from '@/components/common/ConfirmDialog'
import { Logo } from '@/components/common/Logo'
import '@/pages/LegalPage.css'

/** Around app pages that work without an account, for people who aren't signed in. */
export default function GuestShell() {
  return (
    <div className="legal-shell">
      <nav className="legal-nav">
        <Link to="/" className="legal-nav-brand" aria-label="Pencekeep home"><Logo size={28} withWordmark /></Link>
        <div className="legal-nav-links">
          <Link to="/login" className="legal-nav-link">Sign in</Link>
          <Link to="/signup" className="legal-nav-link">Create account</Link>
        </div>
      </nav>
      <main className="legal-main"><Outlet /></main>
      <footer className="legal-footer">
        <span>Pencekeep · Part of <a href="https://bustandeen.com">Bustandeen</a></span>
        <div className="legal-footer-links">
          <Link to="/privacy">Privacy</Link>
          <Link to="/terms">Terms</Link>
        </div>
      </footer>
      <ConfirmDialog />
    </div>
  )
}
