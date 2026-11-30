"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import {
  User,
  StoreStatus,
  StatusLogEntry,
  StoreHour,
  StoreClosure,
  MenuItem,
  Order,
  ExtractionJob,
  ChatLog,
  Faq,
  AutoReplyTemplate,
  SiteContent,
} from "../types";
import { generateSeedData, INITIAL_MENU } from "./seed";

export const DUMMY_STORAGE_KEY = "mm_dummy_state_v1";
export const CATALOG_SCHEMA_VERSION = 2;

export type DummyState = {
  catalogVersion?: number;
  users: User[];
  menu: MenuItem[];
  storeStatus: StoreStatus;
  statusLogs: StatusLogEntry[];
  hours: StoreHour[];
  scheduledClosures?: StoreClosure[];
  faqs: Faq[];
  autoReply: AutoReplyTemplate;
  siteContent: SiteContent;
  extractionJobs: ExtractionJob[];
  orders: Order[];
  chatLogs: ChatLog[];
};

let memoryState: DummyState | null = null;
const listeners = new Set<() => void>();

export function subscribeToStore(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyListeners() {
  listeners.forEach((l) => l());
}

function needsCatalogMigration(parsed: Partial<DummyState>): boolean {
  if (parsed.catalogVersion !== CATALOG_SCHEMA_VERSION) return true;
  if (!Array.isArray(parsed.menu) || parsed.menu.length === 0) return true;
  const hasAirMineral = parsed.menu.some(
    (m) => m.name?.trim().toLowerCase() === "air mineral"
  );
  const hasStaleEsTeler = parsed.menu.some(
    (m) => m.name?.trim().toLowerCase().includes("es teler") && m.price !== 20000
  );
  const hasLegacyOriginalName = parsed.menu.some(
    (m) => m.name?.trim().toLowerCase() === "mie ayam original"
  );
  return !hasAirMineral || hasStaleEsTeler || hasLegacyOriginalName;
}

export function getDummyState(): DummyState {
  if (typeof window === "undefined") {
    if (!memoryState) {
      memoryState = { ...generateSeedData(), catalogVersion: CATALOG_SCHEMA_VERSION };
    }
    return memoryState;
  }

  try {
    const raw = localStorage.getItem(DUMMY_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as DummyState;
      if (needsCatalogMigration(parsed)) {
        const migrated: DummyState = {
          ...parsed,
          catalogVersion: CATALOG_SCHEMA_VERSION,
          menu: INITIAL_MENU,
        };
        memoryState = migrated;
        try {
          localStorage.setItem(DUMMY_STORAGE_KEY, JSON.stringify(migrated));
        } catch {
          // Abaikan quota error saat migrasi cache lokal
        }
        return migrated;
      }
      memoryState = parsed;
      return parsed;
    }
  } catch (err) {
    console.warn("Failed reading localStorage:", err);
  }

  if (!memoryState) {
    memoryState = { ...generateSeedData(), catalogVersion: CATALOG_SCHEMA_VERSION };
    try {
      localStorage.setItem(DUMMY_STORAGE_KEY, JSON.stringify(memoryState));
    } catch (e) {
      console.warn("Failed saving seed to localStorage:", e);
    }
  }
  return memoryState;
}

export function saveDummyState(newState: DummyState) {
  const versionedState: DummyState = {
    ...newState,
    catalogVersion: CATALOG_SCHEMA_VERSION,
  };
  memoryState = versionedState;
  if (typeof window !== "undefined") {
    try {
      localStorage.setItem(DUMMY_STORAGE_KEY, JSON.stringify(versionedState));
    } catch (e) {
      console.warn("localStorage quota exceeded or write failed; keeping in memory", e);
    }
  }
  notifyListeners();
}

export function resetDummyState() {
  const seed = { ...generateSeedData(), catalogVersion: CATALOG_SCHEMA_VERSION };
  saveDummyState(seed);
}

const DummyStoreContext = createContext<{
  isReady: boolean;
  resetToSeed: () => void;
}>({
  isReady: false,
  resetToSeed: () => {},
});

export function DummyStoreProvider({ children }: { children: React.ReactNode }) {
  const [isReady, setIsReady] = useState(false);

  useEffect(() => {
    getDummyState();
    setIsReady(true);
  }, []);

  return (
    <DummyStoreContext.Provider
      value={{
        isReady,
        resetToSeed: resetDummyState,
      }}
    >
      {children}
    </DummyStoreContext.Provider>
  );
}

export function useDummyStore() {
  return useContext(DummyStoreContext);
}

