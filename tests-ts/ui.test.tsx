import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { modalState, state } from "../src/core/store";
import { defaultProfile } from "../src/core/storage";
import { EMAIL_CONFIRMATION_ENABLED, LoginView } from "../src/views/LoginView";
import { HubView } from "../src/views/HubView";
import { MarkdownHtml } from "../src/components/MarkdownHtml";
import { SiteGuideModal } from "../src/components/modals/SiteGuideTour";
import { renderRichExplanation } from "../src/core/markdown";

describe("React UI smoke & parity tests", () => {
  it("renders LoginView with login and register tabs", () => {
    state.authMode = "login";
    state.authError = "";
    render(<LoginView />);
    expect(screen.getByRole("tab", { name: "ورود" })).toHaveAttribute("aria-selected", "true");
    expect(screen.getByRole("tab", { name: "ساخت حساب" })).toBeInTheDocument();
    expect(screen.getByLabelText("ایمیل یا نام کاربری")).toBeInTheDocument();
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

  it("switches LoginView editorial showcase tabs, keeps local guest entry, and disables email confirmation gate for now", () => {
    expect(EMAIL_CONFIRMATION_ENABLED).toBe(false);
    state.authMode = "login";
    state.authError = "";
    render(<LoginView />);

    expect(screen.getByRole("button", { name: "ورود محلی (بدون حساب)" })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: "درسنامه و هایلایت" })).toHaveAttribute("aria-selected", "true");

    fireEvent.click(screen.getByRole("tab", { name: "پاسخنامهٔ ۴کارته" }));
    expect(screen.getByText(/آمیگدال هستهٔ اصلی پردازش ترس/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: "دروس بالینی" }));
    expect(screen.getByText(/مجموعهٔ درسی و مهارت بالینی/)).toBeInTheDocument();
  });

  it("runs interactive SiteGuideModal stages (progress, quiz anti-spoiler, live search, live font apply)", () => {
    modalState.siteGuideOpen = true;
    state.bookSize = "16.5px";
    render(<SiteGuideModal />);

    expect(screen.getByText(/بخش ۱ از ۶/)).toBeInTheDocument();

    // Quiz stage: starts unanswered (hides 'i' badge until answered) and supports lesson jump & return
    fireEvent.click(screen.getByRole("tab", { name: /تست و پاسخنامه/ }));
    expect(screen.queryByTitle(/اطلاعات سؤال/)).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /پنوموتوراکس/ }));
    expect(screen.getByTitle(/اطلاعات سؤال/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "مرور در درسنامه" }));
    expect(screen.getByRole("button", { name: /بازگشت به تست/ })).toBeInTheDocument();

    // Search stage: filters live
    fireEvent.click(screen.getByRole("tab", { name: /جستجو و میانبرها/ }));
    fireEvent.click(screen.getByRole("button", { name: "آمیگدال" }));
    expect(screen.getByText(/نقش آمیگدال در پردازش ترس/)).toBeInTheDocument();

    // Settings stage: live font size apply updates state.bookSize
    fireEvent.click(screen.getByRole("tab", { name: /خوانایی و آفلاین/ }));
    const range = screen.getByLabelText("تست اندازهٔ متن");
    fireEvent.change(range, { target: { value: "18" } });
    fireEvent.click(screen.getByRole("button", { name: "اعمال در برنامه" }));
    expect(state.bookSize).toBe("18px");

    modalState.siteGuideOpen = false;
  });
});
