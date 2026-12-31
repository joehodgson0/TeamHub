import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { featureGuides, type FeatureGuide } from "./features-content";

function FeatureVideo({ feature }: { feature: FeatureGuide }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const node = videoRef.current;
    if (!node) return;
    if (typeof IntersectionObserver === "undefined") {
      setReady(true);
      return;
    }
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry?.isIntersecting) {
          setReady(true);
          observer.disconnect();
        }
      },
      { rootMargin: "240px 0px" },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (ready) videoRef.current?.load();
  }, [ready]);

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
        {ready && <source src={feature.videoSrc} type="video/mp4" />}
        {ready && (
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

      <div className="tidi-features-layout">
        <nav className="tidi-features-toc" aria-label="Feature sections">
          <p className="tidi-kicker">On this page</p>
          <ol>
            {featureGuides.map((feature) => (
              <li key={feature.id}>
                <a href={`#${feature.id}`}>{feature.title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="tidi-features-sections">
          {featureGuides.map((feature, index) => (
            <section
              key={feature.id}
              id={feature.id}
              className="tidi-feature-section"
              aria-labelledby={`${feature.id}-heading`}
            >
              <p className="tidi-kicker">Feature {String(index + 1).padStart(2, "0")}</p>
              <h2 id={`${feature.id}-heading`}>{feature.title}</h2>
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
              <FeatureVideo feature={feature} />
            </section>
          ))}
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
