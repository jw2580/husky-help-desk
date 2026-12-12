import { useState, useSyncExternalStore, type MouseEvent } from "react";
import { ArrowSquareOut, GlobeHemisphereWest } from "@phosphor-icons/react";
import keyDatesPreview from "../../assets/uw-key-dates-preview.webp";

type SourcePage = {
  title: string;
  inline?: boolean;
  snapshot?: { image: string; date: string; description: string };
};

const keyDates: SourcePage = {
  title: "Key dates",
  snapshot: {
    image: keyDatesPreview,
    date: "Dec 10, 2026",
    description: "UW Student Financial Aid’s calendar of application deadlines, tuition dates and quarterly disbursements.",
  },
};

// Framing permissions belong to individual sites and paths. Edited URLs open externally by default.
const officialPages: Record<string, SourcePage> = {
  "https://www.washington.edu/financialaid/applying-for-aid/key-dates/": keyDates,
  "https://www.washington.edu/financialaid/key-dates/": keyDates,
  "https://registrar.washington.edu/transcripts/pt-faqs/": { title: "FAQs for UW Transcripts and Parchment", inline: true },
  "https://www.washington.edu/students/reg/2627cal.html": { title: "2026–2027 Academic Calendar", inline: true },
  "https://iss.washington.edu/travel/travel-signatures/": { title: "Travel Signatures", inline: true },
  "https://iss.washington.edu/academics-f-1/enrollment-exceptions-f-1/": { title: "Enrollment Exceptions", inline: true },
  "https://it.uw.edu/help/netid/": { title: "UW NetID/Login Help", inline: true },
  "https://hfs.uw.edu/live/apply-for-housing-new-residents/": { title: "Apply for Housing — New Residents" },
  "https://hfs.uw.edu/live/uw-housing-agreements/application-cancellation-deferment-and-agreement-termination/": { title: "Application Cancellation & Termination" },
};

function watchConnection(callback: () => void) {
  window.addEventListener("online", callback);
  window.addEventListener("offline", callback);
  return () => {
    window.removeEventListener("online", callback);
    window.removeEventListener("offline", callback);
  };
}

function openBesideReader(event: MouseEvent<HTMLAnchorElement>) {
  if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey
    || !window.matchMedia("(min-width: 900px)").matches) return;

  const width = Math.min(960, Math.round(window.screen.availWidth * .63));
  const height = Math.min(900, Math.round(window.screen.availHeight * .86));
  const left = Math.max(0, window.screenX + window.outerWidth - width);
  const popup = window.open("", "_blank", `popup,width=${width},height=${height},left=${left},top=${window.screenY + 20}`);
  if (!popup) return; // Preserve the normal external link if window creation is unavailable.
  popup.opener = null;
  const link = popup.document.createElement("a");
  link.href = event.currentTarget.href;
  link.rel = "noreferrer";
  popup.document.body.appendChild(link);
  link.click();
  event.preventDefault();
}

export function PolicySource({ href }: { href: string }) {
  const pageUrl = new URL(href);
  pageUrl.hash = "";
  const source = officialPages[pageUrl.href];
  const online = useSyncExternalStore(watchConnection, () => navigator.onLine);
  const [failed, setFailed] = useState(false);
  const showFrame = source?.inline && online && !failed && pageUrl.origin !== window.location.origin;
  const fallbackMessage = !online ? "Connect to the internet to view this website."
    : failed ? "The preview couldn’t load. Choose Open website to visit the source." : null;

  const externalLink = {
    href,
    target: "_blank",
    rel: "noopener noreferrer",
    referrerPolicy: "no-referrer" as const,
    onClick: openBesideReader,
    "aria-label": "Open official source in a new window",
  };

  return (
    <section className="library-source" aria-label="Official source">
      <div className="source-bar">
        <div className="source-origin">
          <GlobeHemisphereWest size={19} aria-hidden="true" />
          <div><h3>Official source</h3><span>{pageUrl.hostname}</span></div>
        </div>
        {source?.snapshot ? <span className="source-date">Page snapshot · {source.snapshot.date}</span> : (
          <a {...externalLink}>Open website <ArrowSquareOut size={15} aria-hidden="true" /></a>
        )}
      </div>
      {source?.snapshot ? (
        <a {...externalLink} className="source-snapshot">
          <img src={source.snapshot.image} alt="" width={830} height={529} />
          <span className="source-snapshot-text">
            <strong>{source.title}</strong>
            <span>{source.snapshot.description}</span>
            <span className="source-snapshot-action">Open website <ArrowSquareOut size={15} aria-hidden="true" /></span>
          </span>
        </a>
      ) : showFrame ? (
        <iframe src={href} title={`Official website: ${source.title}`}
          sandbox="allow-scripts allow-same-origin" referrerPolicy="no-referrer"
          onError={() => setFailed(true)} />
      ) : (source || fallbackMessage) && (
        <div className="source-card">
          {source && <h4>{source.title}</h4>}
          {fallbackMessage && <small>{fallbackMessage}</small>}
        </div>
      )}
    </section>
  );
}
