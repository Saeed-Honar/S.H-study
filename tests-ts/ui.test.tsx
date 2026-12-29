import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { state } from "../src/core/store";
import { defaultProfile } from "../src/core/storage";
import { LoginView } from "../src/views/LoginView";
import { HubView } from "../src/views/HubView";
import { MarkdownHtml } from "../src/components/MarkdownHtml";
import { renderRichExplanation } from "../src/core/markdown";

describe("React UI smoke & parity tests", () => {
  it("renders LoginView with login and register tabs", () => {
    state.authMode = "login";
    state.authError = "";
    render(<LoginView />);
    expect(screen.getByRole("tab", { name: "ورود" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "ساخت حساب" })).toBeInTheDocument();
    expect(screen.getByLabelText("نام کاربری")).toBeInTheDocument();
    expect(screen.getByLabelText("رمز عبور")).toBeInTheDocument();
  });

  it("renders HubView with all 5 core tiles", () => {
    state.profile = defaultProfile("tester");
    state.isAuthenticated = true;
    render(<HubView />);
    expect(screen.getByRole("button", { name: "Deep" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Flash" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Quiz" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "M.D" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Bank" })).toBeInTheDocument();
  });

  it("renders strict 4-card quiz explanation inside MarkdownHtml", () => {
    const html = renderRichExplanation("", {
      q_id: "card_01",
      correct_index: 0,
      explanation_core: "توضیح علمی و کامل گزینه درست در کارت سبز.",
      option_notes: [
        "",
        "دلیل رد گزینه دوم با جزئیات کافی.",
        "دلیل رد گزینه سوم با جزئیات کافی.",
        "دلیل رد گزینه چهارم با جزئیات کافی."
      ]
    });
    const { container } = render(<MarkdownHtml html={html} />);
    expect(container.querySelectorAll(".exp-opt-row.is-correct").length).toBe(1);
    expect(container.querySelectorAll(".exp-opt-row.is-wrong").length).toBe(3);
  });
});
