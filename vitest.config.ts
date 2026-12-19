import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "security",
          root: "./packages/security",
          environment: "node",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "agent-core",
          root: "./packages/agent-core",
          environment: "node",
          include: ["src/**/*.test.ts"],
        },
      },
      {
        test: {
          name: "packages",
          root: "./packages",
          environment: "node",
          include: ["*/src/**/*.test.ts"],
          exclude: ["security/**", "agent-core/**"],
          passWithNoTests: true,
        },
      },
      {
        test: {
          name: "apps",
          root: "./apps",
          environment: "node",
          include: ["*/src/**/*.test.ts"],
          passWithNoTests: true,
        },
      },
      {
        test: {
          name: "agents",
          root: "./agents",
          environment: "node",
          include: ["*/src/**/*.test.ts"],
          passWithNoTests: true,
        },
      },
    ],
  },
});
