import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import {
  companyLegal,
  marqueeItems,
  programmes,
  socialLinks,
  storeProducts,
  type ProgrammeContent,
} from "./content";

const primaryNavLinks = [
  { href: "/home", label: "Home" },
  { href: "/features", label: "Features" },
  { href: "/about-tidi", label: "About TIDI" },
  { href: "/tidi-id", label: "TIDI ID" },
  { href: "/tidification", label: "TIDIfication" },
];

const footerNavLinks = [
  { href: "/home", label: "Home" },
  { href: "/features", label: "Features" },
  { href: "/about-tidi", label: "About TIDI" },
  { href: "/contact", label: "Contact us" },
  { href: "/register", label: "Register" },
  { href: "/login", label: "Login" },
];

const programmeNavLinks = programmes.map((programme) => ({
  href: `/${programme.slug}`,
  label: programme.navLabel,
}));

const moreNavLinks = [
  { href: "/store", label: "Store" },
  { href: "/merchandise", label: "Merchandise" },
  { href: "/associated-clubs", label: "Associated Clubs" },
];

const contactNavLink = { href: "/contact", label: "Contact us" };

function NavDropdown({
  label,
  items,
  location,
  onNavigate,
}: {
  label: string;
  items: Array<{ href: string; label: string }>;
  location: string;
  onNavigate: () => void;
}) {
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeTimer = useRef<number | null>(null);
  const openedByHover = useRef(false);
  const active = items.some((item) => item.href === location);

  function cancelClose() {
    if (closeTimer.current != null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }

  function openMenu() {
    cancelClose();
    openedByHover.current = true;
    setOpen(true);
  }

  function scheduleClose() {
    cancelClose();
    closeTimer.current = window.setTimeout(() => {
      openedByHover.current = false;
      setOpen(false);
    }, 280);
  }

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  useEffect(() => () => cancelClose(), []);

  return (
    <div
      ref={menuRef}
      className={`tidi-nav-menu ${open ? "is-open" : ""}`}
      onMouseEnter={openMenu}
      onMouseLeave={scheduleClose}
    >
      <button
        type="button"
        className={`tidi-nav-menu-button ${active ? "is-active" : ""}`}
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => {
          cancelClose();
          if (openedByHover.current && open) {
            openedByHover.current = false;
            setOpen(true);
            return;
          }
          setOpen((value) => !value);
        }}
      >
        {label}
      </button>
      <div className="tidi-nav-menu-panel" hidden={!open}>
        {items.map((item) => (
          <Link
            key={item.href}
            href={item.href}
            aria-current={location === item.href ? "page" : undefined}
            onClick={() => {
              setOpen(false);
              onNavigate();
            }}
          >
            {item.label}
          </Link>
        ))}
      </div>
    </div>
  );
}

export function MarketingLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const { isAuthenticated, user, logout } = useAuth();

  return (
    <div className="tidi-site">
      <a href="#tidi-content" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:bg-primary focus:px-3 focus:py-2 focus:text-primary-foreground">
        Skip to content
      </a>
      <header className="tidi-header">
        <div className="tidi-header-inner tidi-header-bar">
          <Link href="/home" className="tidi-brand" onClick={() => setOpen(false)}>
            <img src="/crest.webp" alt="" />
            <div>
              <strong>TIDI</strong>
              <span>SPORTS ACADEMY</span>
            </div>
          </Link>
          <button
            type="button"
            className="tidi-menu-button"
            aria-expanded={open}
            aria-controls="tidi-nav"
            onClick={() => setOpen((value) => !value)}
          >
            Menu
          </button>
          <nav id="tidi-nav" className={`tidi-nav ${open ? "is-open" : ""}`} aria-label="Primary">
            {primaryNavLinks.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                aria-current={location === item.href ? "page" : undefined}
                onClick={() => setOpen(false)}
              >
                {item.label}
              </Link>
            ))}
            <NavDropdown
              label="Programmes"
              items={programmeNavLinks}
              location={location}
              onNavigate={() => setOpen(false)}
            />
            <NavDropdown
              label="More"
              items={moreNavLinks}
              location={location}
              onNavigate={() => setOpen(false)}
            />
            <Link
              href={contactNavLink.href}
              aria-current={location === contactNavLink.href || location === "/contact-us" ? "page" : undefined}
              onClick={() => setOpen(false)}
            >
              {contactNavLink.label}
            </Link>
            {isAuthenticated ? (
              <>
                <Link href="/dashboard" onClick={() => setOpen(false)}>Dashboard</Link>
                <button type="button" className="tidi-text-link" onClick={() => logout()}>
                  Sign out{user?.firstName ? ` (${user.firstName})` : ""}
                </button>
              </>
            ) : (
              <>
                <Link href="/register" className="tidi-register" onClick={() => setOpen(false)}>
                  Register
                </Link>
                <Link href="/login" onClick={() => setOpen(false)}>Login</Link>
              </>
            )}
          </nav>
        </div>
      </header>
      <main id="tidi-content">{children}</main>
      <Marquee />
      <footer className="tidi-footer">
        <div className="tidi-footer-inner">
          <p className="tidi-kicker">TiDI Sports Academy</p>
          <nav className="tidi-footer-nav" aria-label="Footer">
            {footerNavLinks.map((item) => (
              <Link key={item.href} href={item.href}>
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="tidi-social">
            {socialLinks.map((link) => (
              <a key={link.label} href={link.href} rel="noreferrer" target="_blank">
                {link.label}
              </a>
            ))}
          </div>
          <p>{companyLegal.copyright}</p>
          <p className="mt-2">{companyLegal.office}</p>
          <p className="mt-3 text-sm">{companyLegal.ip}</p>
        </div>
      </footer>
    </div>
  );
}

export function Marquee() {
  const sequence = [...marqueeItems, ...marqueeItems, ...marqueeItems, ...marqueeItems];
  return (
    <div className="tidi-marquee" aria-hidden="true">
      <div className="tidi-marquee-track">
        {sequence.map((item, index) => (
          <span key={`${item}-${index}`}>{item}</span>
        ))}
      </div>
    </div>
  );
}

export function HomePage() {
  const { isAuthenticated } = useAuth();
  return (
    <>
      <div className="tidi-main">
        <section className="tidi-hero">
          <div>
            <p className="tidi-kicker">TiDI Sports Academy</p>
            <h1>Total Development</h1>
            <p className="tidi-lead">
              Explore the TIDI academy and its specialist programmes, designed to develop confident, creative and physically capable footballers.
            </p>
            <p className="mt-4 text-lg">A complete approach to player development.</p>
            <ul className="mt-4 space-y-1 text-[#d0dfe4]">
              <li>Technical development</li>
              <li>Game intelligence</li>
              <li>Athletic development</li>
            </ul>
            <div className="tidi-actions">
              <Link href="/about-tidi" className="tidi-text-link">Explore the academy</Link>
              {isAuthenticated ? (
                <Link href="/dashboard" className="tidi-register">Dashboard</Link>
              ) : (
                <Link href="/register" className="tidi-register">Register</Link>
              )}
            </div>
          </div>
          <img className="tidi-hero-crest" src="/crest.webp" alt="TiDI Sports Academy crest" />
        </section>
        <section className="tidi-section" aria-label="Programmes">
          <div className="tidi-grid">
            {programmes.map((programme) => (
              <article key={programme.slug} className="tidi-card">
                <img className="crest" src={programme.crest} alt="" />
                <h2>{programme.navLabel}</h2>
                <p>{programme.lead}</p>
                {programme.points.length > 0 && (
                  <ul className="mt-3 list-disc space-y-1 pl-5">
                    {programme.points.slice(0, 4).map((point) => (
                      <li key={point}>{point}</li>
                    ))}
                  </ul>
                )}
                <p className="mt-4">
                  <Link href={`/${programme.slug}`} className="tidi-text-link">
                    Explore {programme.navLabel}
                  </Link>
                </p>
              </article>
            ))}
          </div>
        </section>
      </div>
      <section className="tidi-band">
        <div className="tidi-main grid items-center gap-6 md:grid-cols-[1fr_1.2fr]">
          <div>
            <p className="tidi-kicker">Visionary Acumen</p>
            <h2 className="mt-2 text-4xl uppercase">Anticipate. Innovate. Elevate.</h2>
          </div>
          <img src="/photos/visionary.webp" alt="Visionary Acumen — Anticipate. Innovate. Elevate." />
        </div>
      </section>
    </>
  );
}

export function AboutPage() {
  return (
    <div className="tidi-main tidi-section tidi-prose">
      <p className="tidi-kicker">Elite development academy hub</p>
      <h1 className="tidi-page-title">About TIDI</h1>
      <p className="tidi-lead">TIDI — pronounced ‘TIDY’</p>
      <p className="mt-4 max-w-3xl">
        TIDI stands for Technique, Intent, Discipline and Intelligence. These four principles form the foundation of our identity and underpin our commitment to developing the complete football player.
      </p>
      <p className="mt-3 font-semibold">Developing the player. Developing the person.</p>
      <div className="tidi-split mt-8">
        <img src="/photos/about-crest.webp" alt="TiDI Sports Academy crest" className="tidi-photo max-h-none object-contain" />
        <div>
          <h2>What is TIDI?</h2>
          <Pillar letter="T" title="Technique" body="Developing ball mastery, technical proficiency, creativity and the ability to execute skills effectively under pressure." />
          <Pillar letter="I" title="Intent" body="Training and playing with purpose, making deliberate decisions and taking purposeful action to achieve individual and collective objectives." />
          <Pillar letter="D" title="Discipline" body="Developing self-control, consistency, accountability and the commitment to maintain high standards in training and competition." />
          <Pillar letter="I" title="Intelligence" body="Developing game understanding, spatial awareness, effective decision-making and the ability to adapt to different football environments." />
        </div>
      </div>
      <section className="tidi-section">
        <h2>Who we are</h2>
        <p>Developing the complete football player.</p>
        <p className="mt-3 max-w-3xl">
          TIDI Sports Academy is an Elite Development Academy Hub dedicated to developing the complete football player. We provide a development environment where ambition is supported by expertise, innovation and opportunity. Our approach extends beyond traditional football coaching, integrating technical, tactical, physical, psychological and personal development.
        </p>
      </section>
      <section>
        <h2>Our credentials</h2>
        <p>Elite standards. Professional expectations. Evidenced development.</p>
        <p className="mt-3 max-w-3xl">
          Being an Elite Development Academy Hub is about more than a title. It requires a demonstrable commitment to high-quality coaching, player welfare, structured learning and continuous improvement. Our benchmark draws on the principles of the professional academy environment, including the Premier League’s Elite Player Performance Plan (EPPP) and The FA’s safeguarding expectations.
        </p>
        <div className="tidi-grid mt-6">
          {credentials.map((item) => (
            <article key={item.title} className="tidi-card">
              <h3 className="!text-xl">{item.title}</h3>
              <p>{item.body}</p>
            </article>
          ))}
        </div>
      </section>
      <section className="tidi-section">
        <h2>Staff</h2>
        <p>Expertise. Experience. Continuous professional development.</p>
        <p className="mt-3 max-w-3xl">
          Our staff are highly trained and committed to ongoing continuing professional development (CPD). Through further qualifications, reflective practice and engagement with contemporary coaching and player development methods, our staff continually refine their expertise to support the professional expectations of an Elite Development Academy Hub.
        </p>
        <div className="tidi-split mt-6">
          <article className="tidi-card">
            <p className="tidi-kicker">Coaching and player development</p>
            <h3>Ricky</h3>
            <p>UEFA B Licence | FA Youth Award Accredited</p>
            <p className="mt-3">
              Ricky has over 10 years of experience working in professional football at Category 1 and Category 2 academies. He has helped develop and worked with numerous current professional footballers, including players still competing in the English Premier League and across Europe and the Americas.
            </p>
          </article>
          <article className="tidi-card">
            <p className="tidi-kicker">Talent and psychological development</p>
            <h3>Karl</h3>
            <p>FC Barcelona training | Diploma in Psychological Development of Talent: From Grassroots to Elite</p>
            <p className="mt-3">
              Karl has received training directly from FC Barcelona and holds a diploma in Psychological Development of Talent: From Grassroots to Elite. He has helped develop and continues to work with a number of players currently within the professional football system.
            </p>
          </article>
        </div>
        <p className="mt-4 text-sm">
          These are the standards against which we aim to evaluate our provision. The Elite Development Academy Hub designation describes our development model; it does not represent formal Premier League or EFL academy categorisation or accreditation.
        </p>
        <p className="mt-2 text-sm">Professional reference points: Elite Player Performance Plan | The FA Safeguarding.</p>
      </section>
      <section className="tidi-split">
        <article className="tidi-card">
          <h2>Our mission</h2>
          <p>To develop intelligent, technically accomplished, physically capable and psychologically resilient football players who possess the confidence and independence to thrive in any football environment.</p>
        </article>
        <article className="tidi-card">
          <h2>Our vision</h2>
          <p>To establish a leading Elite Development Academy Hub recognised for its innovative approach to player development, educational excellence and commitment to maximising individual potential.</p>
        </article>
      </section>
      <TotalPillars />
      <p className="mt-8">
        <Link href="/tidi-id" className="tidi-register">Explore the TIDI ID</Link>
      </p>
    </div>
  );
}

const credentials = [
  { title: "Qualified coaching and leadership", body: "Appropriately qualified coaches, clear leadership responsibilities, ongoing professional development and reflective practice, with UEFA qualifications appropriate to the level of delivery." },
  { title: "Structured player development", body: "A progressive, age-appropriate curriculum informed by the TOTAL Development Framework, individual development plans, regular reviews and constructive feedback." },
  { title: "Performance support", body: "Access to appropriate sports science, strength and conditioning, performance analysis and injury prevention guidance, with specialist input where required." },
  { title: "Safeguarding and player welfare", body: "Safer recruitment, appropriate DBS checks, current safeguarding and first-aid training, clear reporting procedures and a culture that prioritises player welfare." },
  { title: "Competitive experience and pathways", body: "Purposeful competitive opportunities, appropriate challenge and transparent progression pathways, including links to higher-level football where opportunities exist." },
  { title: "Education and personal development", body: "A holistic approach that supports educational engagement, psychological resilience, personal responsibility and preparation for life both within and beyond football." },
  { title: "Professional facilities and resources", body: "Safe, suitable training facilities and equipment, appropriate session planning, risk assessments and resources that support high-quality delivery." },
  { title: "Quality assurance and accountability", body: "Regular evaluation of coaching quality, player progress, programme effectiveness and stakeholder feedback, with evidence informing continuous improvement." },
];

export function TidiIdPage() {
  return (
    <div className="tidi-main tidi-section tidi-prose">
      <p className="tidi-kicker">TIDI ID</p>
      <h1 className="tidi-page-title">This is who we are</h1>
      <p className="tidi-lead">
        TIDI Sports Academy is a development environment that shapes well-rounded, intelligent and ambitious players. We provide the structure, standards and opportunities to help every individual reach their potential.
      </p>
      <section className="tidi-section">
        <h2>Our philosophy</h2>
        <p>Technique. Intent. Discipline. Intelligence.</p>
        <p className="mt-3 max-w-3xl">
          TIDI Sports Academy connects grassroots football with professional development standards. Our player-centred model combines High-Level Coaching, Sports Science and Psychology. This approach ensures that we meet the right levels of acquisition in order to ensure the right individual and progress.
        </p>
        <p className="mt-3 max-w-3xl">
          Players are encouraged to manage pressure, build confidence, develop emotional awareness and make decisions in realistic, challenging situations.
        </p>
      </section>
      <TotalPillars />
      <section className="tidi-section">
        <h2>Our intent</h2>
        <p className="max-w-3xl">
          To develop players who are confident, capable and prepared for the next steps in their journey, both on and off the pitch. We aim to create lasting impact through high standards, consistent support and a clear purpose.
        </p>
      </section>
      <section className="tidi-split">
        <div>
          <h2>Visionary Acumen</h2>
          <p>
            Visionary Acumen is the ability to see beyond the immediate situation, recognise emerging opportunities and apply knowledge, creativity and sound judgement to achieve better outcomes. At TIDI Sports Academy, it connects football intelligence with purposeful action, encouraging players to think ahead, solve problems independently and continually raise their standards.
          </p>
          <p className="mt-3">
            Through our TIDI philosophy, TOTAL Development Framework and TIDIfication approach, we embed Visionary Acumen into session design through game-realistic challenges, purposeful questioning, individual targets and reflection. Players are encouraged to explore solutions rather than simply follow instructions.
          </p>
          <Pillar letter="A" title="Anticipate" body="Scanning, recognising patterns, reading opponents and predicting the next phase of play. Coaches create situations that require players to process information before receiving the ball and make proactive decisions." />
          <Pillar letter="I" title="Innovate" body="Exploring creative solutions through conditioned games, changing constraints and open-ended challenges. Players are encouraged to experiment, adapt their techniques and learn from mistakes." />
          <Pillar letter="E" title="Elevate" body="Raising individual performance through progressive challenges, targeted feedback, self-reflection and personal development goals. Players are encouraged to transfer their learning into competitive football and take ownership of their progress." />
        </div>
        <img src="/photos/visionary.webp" alt="Visionary Acumen — Anticipate. Innovate. Elevate." className="tidi-photo bg-[#f7f1e6] object-contain p-4" />
      </section>
    </div>
  );
}

export function TidificationPage() {
  return (
    <div className="tidi-main tidi-section tidi-prose">
      <p className="tidi-kicker">Total development</p>
      <h1 className="tidi-page-title">TIDIfication</h1>
      <p className="tidi-lead">TIDI Sports Academy’s own approach to gamification.</p>
      <p className="mt-3">Play with purpose. Learn through challenge. Develop without limits.</p>
      <p className="mt-4 max-w-3xl">
        TIDIfication transforms traditional football training into an engaging learning experience where every challenge, decision and achievement has a developmental purpose.
      </p>
      <section className="tidi-section">
        <h2>What is gamification?</h2>
        <p className="max-w-3xl">
          Gamification is the application of game-design principles, such as challenges, missions, levels, rewards and progression, to non-game environments to encourage motivation, engagement and learning.
        </p>
        <p className="mt-3 max-w-3xl">
          Within TIDIfication, players are encouraged to understand their objectives, solve problems, overcome challenges and recognise their own progress. The TIDI Philosophy and TOTAL Development Pillars underpin every activity.
        </p>
      </section>
      <div className="tidi-grid">
        <PhotoCard src="/photos/challenges.webp" title="Challenges" body="Purposeful football challenges that develop individual competencies, decision-making and problem-solving." />
        <PhotoCard src="/photos/missions.webp" title="Missions" body="Individual and collective objectives that encourage players to apply their learning in realistic football environments." />
        <PhotoCard src="/photos/progression.webp" title="Progression" body="Progressive levels of difficulty tailored to individual developmental needs, building confidence and ability." />
        <PhotoCard src="/photos/achievements.webp" title="Achievements" body="Recognising personal improvement, effort, application, consistency and mastery of football competencies." />
      </div>
      <section className="tidi-section">
        <h2>TIDIfication development cycle</h2>
        <p>A continuous cycle of purposeful learning, application and improvement.</p>
        <div className="mt-6 grid items-center gap-6 md:grid-cols-[1fr_180px_1fr]">
          <div>
            <Pillar letter="1" title="Challenge" body="Establish a purposeful developmental objective." />
            <Pillar letter="2" title="Explore" body="Investigate, experiment and discover solutions." />
            <Pillar letter="3" title="Apply" body="Transfer learning into realistic football situations." />
          </div>
          <img src="/photos/cycle-crest.webp" alt="" className="mx-auto w-40" />
          <div>
            <Pillar letter="4" title="Reflect" body="Review performance and identify improvements." />
            <Pillar letter="5" title="Progress" body="Build on learning and increase the complexity of the challenge." />
          </div>
        </div>
      </section>
      <section>
        <h2>Embedding the TIDI philosophy</h2>
        <p>Every session has a purpose. Every challenge has an intent.</p>
        <p className="mt-3 max-w-3xl">
          Our coaches design purposeful learning environments that encourage exploration, creativity, independent thinking and intelligent decision-making. Carefully designed challenges, constraints and scenarios encourage players to discover solutions rather than simply follow instructions.
        </p>
        <p className="mt-3 max-w-3xl">
          The emphasis is not solely on winning or accumulating points, but on how players learn, adapt, perform and develop. Challenges are adapted to individual needs, recognising effort and personal progress.
        </p>
      </section>
      <TotalPillars intro="The five pillars underpin the design, delivery and evaluation of every TIDIfied session." notes={[
        ["Technical excellence", "Ball mastery challenges, technical missions and skill-based levels develop creativity and execution under pressure."],
        ["Optimised performance", "Personal performance targets develop movement efficiency, physical conditioning and understanding of performance."],
        ["Tactical intelligence", "Conditioned games and tactical missions develop spatial awareness, game understanding and decision-making."],
        ["Adaptability", "Changing rules and unfamiliar scenarios develop confidence, emotional intelligence and resilience."],
        ["Leadership and learning", "Leadership missions, collaboration and self-assessment develop accountability, independence and professionalism."],
      ]} />
      <section className="tidi-section">
        <h2>Challenge. Achieve. Evolve.</h2>
        <p className="max-w-3xl">
          TIDIfication is not about turning football into a video game. It is about harnessing the motivational and educational principles of gamification to create an engaging, purposeful and individualised football development experience.
        </p>
        <p className="mt-6">
          <Link href="/tidi-id" className="tidi-register">Explore the TIDI ID</Link>
        </p>
      </section>
    </div>
  );
}

export function ProgrammePage({ programme }: { programme: ProgrammeContent }) {
  return (
    <article className="tidi-prose">
      {programme.hero && (
        <img src={programme.hero} alt="" className="tidi-photo max-h-[520px]" />
      )}
      <div className="tidi-main tidi-section">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <div>
            <p className="tidi-kicker">{programme.kicker}</p>
            <h1 className="tidi-page-title max-w-4xl">{programme.title}</h1>
            <p className="tidi-lead">{programme.lead}</p>
          </div>
          <img src={programme.crest} alt="" className="w-28" />
        </div>
        {programme.points.length > 0 && (
          <ul className="mt-6 grid gap-2 md:grid-cols-2">
            {programme.points.map((point) => (
              <li key={point} className="tidi-card">{point}</li>
            ))}
          </ul>
        )}
        {programme.sections.map((section) => (
          <section key={section.heading} className="tidi-section">
            <h2>{section.heading}</h2>
            {section.body && <p className="max-w-3xl">{section.body}</p>}
            {section.points && (
              <div className="tidi-steps mt-6">
                {section.points.map((point) => (
                  <article key={point.title} className="tidi-card tidi-step">
                    <span>{point.title}</span>
                    <p className="mt-2">{point.body}</p>
                  </article>
                ))}
              </div>
            )}
          </section>
        ))}
        <div className="tidi-actions">
          <Link href="/contact" className="tidi-text-link">Enquire now</Link>
          <Link href="/register" className="tidi-register">Register</Link>
          <Link href="/home" className="tidi-text-link">Back to TiDI Academy</Link>
        </div>
      </div>
    </article>
  );
}

export function ContactPage() {
  return (
    <div className="tidi-main tidi-section">
      <p className="tidi-kicker">TiDI Sports Academy</p>
      <h1 className="tidi-page-title">We are here to help</h1>
      <p className="tidi-lead">
        Thank you for your interest in TiDI Sports Academy. Online enquiries will open shortly.
      </p>
      <div className="tidi-coming-soon mt-6 max-w-xl" role="status">
        <p className="tidi-kicker">Coming soon</p>
        <h2 className="mt-2 text-3xl uppercase">Contact form</h2>
        <p className="mt-3">
          The enquiry form is not accepting messages yet. Please check back soon, or follow TiDI on social media for academy news and programme updates.
        </p>
        <div className="tidi-social mt-4">
          {socialLinks.map((link) => (
            <a key={link.label} href={link.href} rel="noreferrer" target="_blank">
              {link.label}
            </a>
          ))}
        </div>
      </div>
      <p className="mt-8 text-sm text-[#b6cbd3]">{companyLegal.office}</p>
    </div>
  );
}

export function StorePage() {
  return (
    <div className="tidi-main tidi-section">
      <p className="tidi-kicker">Store</p>
      <h1 className="tidi-page-title">Store</h1>
      <p className="tidi-lead">
        Browse current TiDI memberships, Soccer School and awards listings. Online checkout is coming soon, so these prices are shown for information only.
      </p>
      <p className="mt-3 max-w-3xl text-[#d0dfe4]">
        Register your interest and the academy will share joining details when enrolment opens.
      </p>
      <div className="tidi-grid mt-8">
        {storeProducts.map((product) => (
          <article key={product.name} className="tidi-card">
            {product.image && <img src={product.image} alt="" className="mb-3 h-40 w-full object-cover" />}
            <h2 className="!text-2xl">{product.name}</h2>
            <p>{product.body}</p>
            <p className="mt-3 font-semibold text-[#e3c589]">
              {product.was ? `Sale price: ${product.price} · Original price: ${product.was}` : product.price}
            </p>
            <p className="mt-4">
              <Link href="/register" className="tidi-text-link">Register your interest</Link>
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}

export function MerchandisePage() {
  return (
    <div className="tidi-main tidi-section">
      <p className="tidi-kicker">Merchandise</p>
      <h1 className="tidi-page-title">Merchandise</h1>
      <p className="tidi-lead">
        Signed-in families order club kit from Kit shop. Staff maintain the catalogue and export supplier orders from the club app.
      </p>
      <p className="mt-3 max-w-3xl text-[#d0dfe4]">
        In the meantime, current membership and programme listings are on the store page.
      </p>
      <p className="mt-6">
        <Link href="/store" className="tidi-text-link">View the current store listings</Link>
      </p>
      <img src="/photos/crest-row.webp" alt="TiDI programme crests" className="tidi-photo mt-8 object-contain" />
    </div>
  );
}

export function AssociatedClubsPage() {
  return (
    <div className="tidi-main tidi-section">
      <p className="tidi-kicker">Associated clubs</p>
      <h1 className="tidi-page-title">Associated clubs</h1>
      <p className="tidi-lead">
        TiDI Sports Academy works alongside partner clubs to support player development. A full public list of associated clubs will be published here.
      </p>
      <p className="mt-3 max-w-3xl text-[#d0dfe4]">
        Register your interest to hear academy news, or visit the programme pages to explore how TiDI develops players.
      </p>
      <p className="mt-6">
        <Link href="/register" className="tidi-register">Register</Link>
      </p>
    </div>
  );
}

export function MarketingNotFound() {
  return (
    <div className="tidi-main tidi-section">
      <p className="tidi-kicker">404</p>
      <h1 className="tidi-page-title">Page not found</h1>
      <p className="tidi-lead">That address is not on the TiDI site. The member area is available after you sign in.</p>
      <div className="tidi-actions">
        <Link href="/home" className="tidi-text-link">Back to home</Link>
        <Link href="/login" className="tidi-register">Login</Link>
      </div>
    </div>
  );
}

function Pillar({ letter, title, body }: { letter: string; title: string; body: string }) {
  return (
    <div className="tidi-pillar">
      <b>{letter}</b>
      <div>
        <h3 className="text-xl uppercase">{title}</h3>
        <p>{body}</p>
      </div>
    </div>
  );
}

function PhotoCard({ src, title, body }: { src: string; title: string; body: string }) {
  return (
    <article className="tidi-card">
      <img src={src} alt="" className="mb-3 h-40 w-full object-cover" />
      <h3>{title}</h3>
      <p>{body}</p>
    </article>
  );
}

const totalPillars = [
  ["T", "Technical excellence", "Developing ball mastery, technical proficiency, creativity and the ability to execute skills effectively under pressure."],
  ["O", "Optimised performance", "Maximising individual potential through sports science, physical conditioning, movement efficiency and performance analysis."],
  ["T", "Tactical intelligence", "Developing game understanding, spatial awareness, decision-making and the ability to adapt to different football environments."],
  ["A", "Adaptability", "Developing psychological resilience, emotional intelligence, confidence and the ability to overcome challenges in competitive environments."],
  ["L", "Leadership and learning", "Developing accountability, independence, communication, professionalism and a commitment to continuous personal development."],
] as const;

function TotalPillars({
  intro = "Five fundamental pillars combining technical excellence, tactical intelligence, physical performance, psychological resilience and personal development.",
  notes,
}: {
  intro?: string;
  notes?: Array<[string, string]>;
}) {
  return (
    <section className="tidi-section">
      <p className="tidi-kicker">Our pillars</p>
      <h2>Total development</h2>
      <p>Developing the complete football player.</p>
      <p className="mt-3 max-w-3xl">{intro}</p>
      {totalPillars.map(([letter, title, body], index) => (
        <Pillar key={title} letter={letter} title={title} body={notes ? notes[index][1] : body} />
      ))}
    </section>
  );
}
