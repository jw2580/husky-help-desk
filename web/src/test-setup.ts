import "@testing-library/jest-dom/vitest";
import type {} from "vitest/jsdom";
import { vi } from "vitest";

// Give each simulated browser its own storage, including on Node versions with global Web Storage.
vi.stubGlobal("localStorage", jsdom.window.localStorage);
