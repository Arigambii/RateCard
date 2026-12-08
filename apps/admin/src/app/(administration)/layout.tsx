import Link from 'next/link';

import { requireAdministrator } from '@/lib/admin-auth';
import { signOut } from '@/app/login/actions';

export const dynamic = 'force-dynamic';

const navigation = [
  {
    label: 'Overview',
    href: '/dashboard',
    permission: 'dashboard.read',
  },
  {
    label: 'Diagnostics',
    href: '/diagnostics',
    permission: 'diagnostics.read',
  },
  {
    label: 'Users',
    href: '/users',
    permission: 'users.read',
  },
  {
    label: 'Audit logs',
    href: '/audit',
    permission: 'audit.read',
  },
  {
    label: 'Security and roles',
    href: '/security',
    permission: 'roles.read',
  },
  {
    label: 'Creators',
    href: '/creators',
    permission: 'profiles.read',
  },
  {
    label: 'Moderation Centre',
    href: '/moderation',
    permission: 'moderation.read',
  },
  {
    label: 'Organisations',
    href: '/organisations',
    permission: 'organisations.read',
  },
  {
    label: 'Portfolios',
    href: '/portfolios',
    permission: 'portfolios.read',
  },
  {
    label: 'Media Storage',
    href: '/media',
    permission: 'media.read',
  },
  {
    label: 'System Health',
    href: '/system-health',
    permission: 'diagnostics.read',
  },
];

export default async function AdministrationLayout({
  children,
}: {
  children: React.ReactNode;
}) {

  const administrator = await requireAdministrator();

  return (
    <div className="admin-shell">

      <aside className="admin-sidebar">

        <p className="sidebar-brand">RateCard.</p>
        <p className="sidebar-eyebrow">
          Administration
        </p>

        <nav className="admin-navigation">

          {navigation
            .filter(item =>
              administrator.session.permissions.includes(
                item.permission
              )
            )
            .map(item => (
              <Link key={item.href} href={item.href}>
                {item.label}
              </Link>
            ))}

        </nav>

        <div className="sidebar-account">

          <p>{administrator.email}</p>

          <span>
            {administrator.session.roles
              .map(role => role.name)
              .join(', ')}
          </span>

          <form action={signOut}>
            <button className="signout-button">
              Sign out
            </button>
          </form>

        </div>

      </aside>

      <div className="admin-main">

        <header className="admin-header">

          <strong>Platform administration</strong>

          <span className="environment-label">
            Local development
          </span>

        </header>

        <main className="admin-content">
          {children}
        </main>

      </div>

    </div>
  );
}