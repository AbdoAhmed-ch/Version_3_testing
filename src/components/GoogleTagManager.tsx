"use client";

import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { usePathname, useSearchParams } from "next/navigation";

type Consent = "granted" | "denied" | null;

declare global {
  interface Window {
    dataLayer?: unknown[];
    gtag?: (...args: unknown[]) => void;
    [key: `ga-disable-${string}`]: boolean;
  }
}

const gtmContainerId = "GTM-5LKXSPDH";
const measurementId = "G-5F0R8CEJQ9";
const consentStorageKey = "chameleon_ga_consent";

export default function GoogleTagManager() {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const search = searchParams.toString();
  const pagePath = `${pathname}${search ? `?${search}` : ""}`;
  const [consent, setConsent] = useState<Consent>(null);
  const [isReady, setIsReady] = useState(false);
  const [gtmInitialized, setGtmInitialized] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [isArabic, setIsArabic] = useState(false);
  const [storageError, setStorageError] = useState(false);
  const lastPageView = useRef<string | null>(null);

  useEffect(() => {
    setIsArabic(navigator.language.toLowerCase().startsWith("ar"));

    try {
      const savedConsent = localStorage.getItem(consentStorageKey);
      if (savedConsent === "granted" || savedConsent === "denied") {
        setConsent(savedConsent);
      }
    } catch (error) {
      console.error("Could not read Google Analytics consent preference.", error);
      setStorageError(true);
    } finally {
      setIsReady(true);
    }
  }, []);

  useEffect(() => {
    if (consent !== "granted" || gtmInitialized) return;

    window.dataLayer = window.dataLayer ?? [];
    window.gtag = (...args: unknown[]) => {
      window.dataLayer?.push(args);
    };
    window[`ga-disable-${measurementId}`] = false;
    window.gtag("consent", "default", { analytics_storage: "denied" });
    window.gtag("consent", "update", { analytics_storage: "granted" });
    window.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
    lastPageView.current = pagePath;
    setGtmInitialized(true);
  }, [consent, gtmInitialized, pagePath]);

  useEffect(() => {
    if (!gtmInitialized) return;

    const analyticsStorage = consent === "granted" ? "granted" : "denied";
    window[`ga-disable-${measurementId}`] = analyticsStorage === "denied";
    window.gtag?.("consent", "update", {
      analytics_storage: analyticsStorage,
    });

    if (analyticsStorage === "denied") {
      lastPageView.current = null;
    }
  }, [consent, gtmInitialized]);

  useEffect(() => {
    if (consent !== "granted") {
      lastPageView.current = null;
      return;
    }

    if (!gtmInitialized) return;
    if (lastPageView.current === pagePath) return;
    lastPageView.current = pagePath;
    window.dataLayer?.push({
      event: "page_view",
      page_path: pagePath,
      page_title: document.title,
      page_location: window.location.href,
    });
  }, [consent, gtmInitialized, pagePath]);

  function saveConsent(nextConsent: Exclude<Consent, null>) {
    try {
      localStorage.setItem(consentStorageKey, nextConsent);
    } catch (error) {
      console.error("Could not save Google Analytics consent preference.", error);
      setStorageError(true);
      return;
    }

    setStorageError(false);
    setConsent(nextConsent);
    setIsEditing(false);

    if (nextConsent === "denied") {
      window[`ga-disable-${measurementId}`] = true;
    }
  }

  if (!isReady) return null;

  const copy = isArabic
    ? {
        description: "نستخدم Google Analytics لفهم استخدام الموقع. لن يبدأ التتبع إلا بموافقتك، ويمكنك تغيير اختيارك لاحقًا من إعدادات الخصوصية.",
        accept: "موافقة",
        reject: "رفض",
        settings: "إعدادات الخصوصية",
        title: "خصوصية التحليلات",
        error: "تعذر حفظ اختيارك. سيظل التتبع متوقفًا.",
      }
    : {
        description: "We use Google Analytics to understand site usage. Tracking starts only with your permission, and you can change your choice later in Privacy settings.",
        accept: "Accept",
        reject: "Reject",
        settings: "Privacy settings",
        title: "Analytics privacy",
        error: "Your choice could not be saved. Tracking will remain off.",
      };

  return (
    <>
      {consent === "granted" && gtmInitialized && (
        <Script
          id="google-tag-manager"
          src={`https://www.googletagmanager.com/gtm.js?id=${gtmContainerId}`}
          strategy="afterInteractive"
        />
      )}

      {consent && !isEditing && (
        <button
          type="button"
          onClick={() => setIsEditing(true)}
          className="fixed bottom-4 right-4 z-[100] rounded-full border border-border bg-background px-4 py-2 text-sm text-foreground shadow-lg hover:bg-muted"
        >
          {copy.settings}
        </button>
      )}

      {(!consent || isEditing) && (
        <section
          aria-label={copy.title}
          className="fixed bottom-4 right-4 z-[100] w-[calc(100%-2rem)] max-w-md rounded-xl border border-border bg-background p-4 text-foreground shadow-xl"
        >
          <h2 className="mb-2 text-base font-semibold">{copy.title}</h2>
          <p className="text-sm text-muted-foreground">{copy.description}</p>
          {storageError && (
            <p role="alert" className="mt-2 text-sm text-destructive">
              {copy.error}
            </p>
          )}
          <div className="mt-4 flex justify-end gap-2">
            <button
              type="button"
              onClick={() => saveConsent("denied")}
              className="rounded-md border border-border px-3 py-2 text-sm hover:bg-muted"
            >
              {copy.reject}
            </button>
            <button
              type="button"
              onClick={() => saveConsent("granted")}
              className="rounded-md bg-primary px-3 py-2 text-sm text-primary-foreground hover:bg-primary/90"
            >
              {copy.accept}
            </button>
          </div>
        </section>
      )}
    </>
  );
}
