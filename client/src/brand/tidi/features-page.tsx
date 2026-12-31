import { useEffect, useRef, useState, type MouseEvent } from "react";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import {
  collapseAllFeatureSections,
  expandAllFeatureSections,
  openFeatureSection,
  parseFeatureHash,
  toggleFeatureSection,
} from "./features-accordion";
import { featureGuides, type FeatureGuide } from "./features-content";

function prefersReducedMotion() {
  return typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function scrollToFeature(id: string) {
  document.getElementById(id)?.scrollIntoView({
    behavior: prefersReducedMotion() ? "auto" : "smooth",
    block: "start",
  });
}

function FeatureVideo({ feature, active }: { feature: FeatureGuide; active: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    if (active) setLoaded(true);
  }, [active]);

  useEffect(() => {
    if (!active) videoRef.current?.pause();
  }, [active]);

  useEffect(() => {
    if (loaded) videoRef.current?.load();
  }, [loaded]);

  return (
    <figure className="tidi-feature-video">
      <video
        ref={videoRef}
        controls
        preload="none"
        poster={feature.posterSrc}
        playsInline
        aria-label={feature.videoLabel}
      >
        {loaded && <source src={feature.videoSrc} type="video/mp4" />}
        {loaded && (
          <track
            kind="captions"
            src={feature.captionsSrc}
            srcLang="en"
            label="English"
            default
          />
        )}
        Your browser cannot play this demonstration clip.
      </video>
      <figcaption>{feature.videoLabel}. The clip uses made-up demonstration data.</figcaption>
    </figure>
  );
}

export function FeaturesPage() {
  const { isAuthenticated } = useAuth();
  const [openIds, setOpenIds] = useState<string[]>([]);

  useEffect(() => {
    function openFromHash() {
      const id = parseFeatureHash(window.location.hash);
      if (!id) return;
      setOpenIds((current) => openFeatureSection(current, id));
      window.requestAnimationFrame(() => scrollToFeature(id));
    }
    openFromHash();
    window.addEventListener("hashchange", openFromHash);
    return () => window.removeEventListener("hashchange", openFromHash);
  }, []);

  function openAndScroll(id: string) {
    setOpenIds((current) => openFeatureSection(current, id));
    if (window.location.hash !== `#${id}`) {
      window.history.replaceState(null, "", `#${id}`);
    }
    window.requestAnimationFrame(() => scrollToFeature(id));
  }

  function onTocClick(event: MouseEvent<HTMLAnchorElement>, id: string) {
    event.preventDefault();
    openAndScroll(id);
  }

  return (
    <div className="tidi-main tidi-section tidi-features">
      <p className="tidi-kicker">Club platform</p>
      <h1 className="tidi-page-title">Features</h1>
      <p className="tidi-lead">
        TiDI Sports Academy uses one club platform for registration, memberships, kit, fixtures and family communication.
        This guide explains what each part does, who can use it, and how to get started.
      </p>
      <div className="tidi-actions">
        {isAuthenticated ? (
          <Link href="/dashboard" className="tidi-register">Open the club app</Link>
        ) : (
          <>
            <Link href="/register" className="tidi-register">Register</Link>
            <Link href="/login" className="tidi-text-link">Sign in</Link>
          </>
        )}
      </div>

      <div className="tidi-features-toolbar">
        <button
          type="button"
          className="tidi-features-control"
          data-testid="features-expand-all"
          onClick={() => setOpenIds(expandAllFeatureSections())}
        >
          Expand all
        </button>
        <button
          type="button"
          className="tidi-features-control"
          data-testid="features-collapse-all"
          onClick={() => setOpenIds(collapseAllFeatureSections())}
        >
          Collapse all
        </button>
      </div>

      <div className="tidi-features-layout">
        <nav className="tidi-features-toc" aria-label="Feature sections">
          <p className="tidi-kicker">On this page</p>
          <ol>
            {featureGuides.map((feature) => (
              <li key={feature.id}>
                <a href={`#${feature.id}`} onClick={(event) => onTocClick(event, feature.id)}>
                  {feature.title}
                </a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="tidi-features-sections">
          {featureGuides.map((feature, index) => {
            const open = openIds.includes(feature.id);
            const headingId = `${feature.id}-heading`;
            const panelId = `${feature.id}-panel`;
            return (
              <section
                key={feature.id}
                id={feature.id}
                className={`tidi-feature-section ${open ? "is-open" : ""}`}
                aria-labelledby={headingId}
              >
                <h2>
                  <button
                    type="button"
                    id={headingId}
                    className="tidi-feature-toggle"
                    aria-expanded={open}
                    aria-controls={panelId}
                    data-testid={`feature-toggle-${feature.id}`}
                    onClick={() => setOpenIds((current) => toggleFeatureSection(current, feature.id))}
                  >
                    <span className="tidi-feature-heading-text">
                      <span className="tidi-kicker">Feature {String(index + 1).padStart(2, "0")}</span>
                      <span className="tidi-feature-title">{feature.title}</span>
                      <span className="tidi-feature-summary">{feature.summary}</span>
                    </span>
                    <span className="tidi-feature-icon" aria-hidden="true">{open ? "−" : "+"}</span>
                  </button>
                </h2>
                <div
                  id={panelId}
                  className={`tidi-feature-panel ${open ? "is-open" : ""}`}
                  role="region"
                  aria-labelledby={headingId}
                  aria-hidden={!open}
                  ref={(node) => {
                    if (node) node.inert = !open;
                  }}
                >
                  <div className="tidi-feature-panel-inner">
                    <p className="tidi-feature-copy">{feature.description}</p>
                    <p className="tidi-feature-roles">
                      <span>Who can use it</span>
                      {feature.roles.join(" · ")}
                    </p>
                    <h3>How to use it</h3>
                    <ol className="tidi-feature-steps">
                      {feature.steps.map((step) => (
                        <li key={step}>{step}</li>
                      ))}
                    </ol>
                    <FeatureVideo feature={feature} active={open} />
                  </div>
                </div>
              </section>
            );
          })}
        </div>
      </div>

      <section className="tidi-feature-cta" aria-labelledby="features-cta-heading">
        <h2 id="features-cta-heading">Ready to join the club app?</h2>
        <p>
          Register a family account, or sign in if you already have one. Club staff can then share team codes, policies and membership details from inside TiDI.
        </p>
        <div className="tidi-actions">
          {isAuthenticated ? (
            <Link href="/dashboard" className="tidi-register">Go to dashboard</Link>
          ) : (
            <>
              <Link href="/register" className="tidi-register">Register</Link>
              <Link href="/login" className="tidi-text-link">Sign in</Link>
            </>
          )}
        </div>
      </section>
    </div>
  );
}
