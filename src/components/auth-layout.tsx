import { SiteFooter } from "./site-footer";
import { BrandName } from "./brand-name";

/** The split sign-in layout shared by sign-in, organization setup and invite pages. */
export function AuthLayout({ children, pitch }: { children: React.ReactNode; pitch?: React.ReactNode }) {
  return (
    <>
      <main className="login" id="main">
        <section className="login-story">
          <a className="login-brand" href="/">
            <span className="login-mark" aria-hidden="true">M</span>
            <BrandName />
          </a>
          <div className="login-pitch">
            {pitch ?? (
              <>
                <h1>Price an Azure estate without the spreadsheet fog.</h1>
                <ul className="login-facts">
                  <li>Live Microsoft retail rates, including reservations and savings plans, across dozens of Azure regions.</li>
                  <li>A full bill of materials for VMs, disks, Kubernetes, databases and networking.</li>
                  <li>One private workspace per organization: invite your team, share quotes with clients.</li>
                </ul>
              </>
            )}
          </div>
          <p className="login-fine">
            Independent tool, not affiliated with Microsoft. Prices are Microsoft retail list rates; USD is authoritative and other currencies are estimates.
          </p>
        </section>
        <section className="login-form">
          <div className="login-card">{children}</div>
        </section>
      </main>
      <SiteFooter />
    </>
  );
}
