import * as DocumentPicker from "expo-document-picker";
import { act, fireEvent, renderRouter, screen, waitFor } from "expo-router/testing-library";
import { Linking } from "react-native";
import { getBrandKit, getSettings, lastContactMessage, resetAccountMocks, setCloningEnabled, useGoogleAccount, useRazorpayPlan } from "@mocks/account";
import * as Sharing from "expo-sharing";
import { usePhonePrefs, DEFAULT_PHONE_PREFS } from "@/lib/phonePrefs";
import { useAutoClipDraft } from "../../create/draft";
import { setToolUploadIO } from "../../create/toolUpload";
import { resetMockScenarios, setMockDelay, setMockScenario } from "@mocks/core";
import { useSession } from "@/state/session";
import { makeWrapper } from "@/test/providers";
import { BrandKitScreen } from "../BrandKitScreen";
import { CreditsScreen, SubscriptionScreen } from "../BillingScreens";
import { NotificationsScreen } from "../NotificationsScreen";
import { ProfileScreen } from "../ProfileScreen";
import { SettingsScreen } from "../SettingsScreen";
import { HelpScreen, LegalScreen } from "../SupportScreens";
import { VoicesScreen } from "../VoicesScreen";

jest.mock("expo-document-picker", () => ({ getDocumentAsync: jest.fn() }));
const pickDocument = DocumentPicker.getDocumentAsync as jest.Mock;

/** The You tab's screens plus stubs for where they link to. */
const routes = {
  "you/index": ProfileScreen,
  "you/my-voices": VoicesScreen,
  "you/brand-kit": BrandKitScreen,
  "you/credits": CreditsScreen,
  "you/subscription": SubscriptionScreen,
  "you/notifications": NotificationsScreen,
  "you/settings": SettingsScreen,
  "you/help-support": HelpScreen,
  "you/legal": LegalScreen,
  "create/ai-media": () => null,
  "projects/assets/index": () => null,
  "projects/[id]": () => null,
  "social/index": () => null,
  "social/scheduled-posts": () => null,
  "social/insights/index": () => null,
};
const open = async (url: string) => renderRouter(routes, { initialUrl: url, wrapper: makeWrapper() });
const press = async (name: string | RegExp) => fireEvent.press(screen.getByRole("button", { name }));
let openURL: jest.SpyInstance;

beforeEach(() => {
  setMockDelay(0);
  resetMockScenarios();
  resetAccountMocks();
  pickDocument.mockReset();
  openURL = jest.spyOn(Linking, "openURL").mockResolvedValue(undefined);
  useSession.setState({ signedIn: true });
  usePhonePrefs.setState(DEFAULT_PHONE_PREFS);
  useAutoClipDraft.getState().reset();
});
afterEach(() => openURL.mockRestore());

describe("You", () => {
  it("shows plan, level and balances, and links to the rest of the tab", async () => {
    const r = await open("/you");
    expect(await screen.findByText("Maya Okafor")).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Plan: Agency, Yearly. Manage" })).toBeOnTheScreen();
    expect(screen.getByLabelText("Level Pro Creator, 1,450 of 2,600 XP")).toBeOnTheScreen();
    expect(screen.getByLabelText("1,171 ai credits")).toBeOnTheScreen();
    await press(/^Notifications, 2 unread/);
    await waitFor(() => expect(r.getPathname()).toBe("/you/notifications"));
  });

  it("renames the account", async () => {
    await open("/you");
    await fireEvent.press(await screen.findByRole("button", { name: "Edit name" }));
    await fireEvent.changeText(screen.getByLabelText("Name"), "Maya O.");
    await press("Save");
    expect(await screen.findByText("Maya O.")).toBeOnTheScreen();
  });

  it("logs out after confirming", async () => {
    await open("/you");
    await fireEvent.press(await screen.findByRole("button", { name: "Log out" }));
    expect(screen.getByText("Log out?")).toBeOnTheScreen();
    await fireEvent.press(screen.getAllByRole("button", { name: "Log out" }).at(-1)!);
    expect(useSession.getState().signedIn).toBe(false);
  });

  it("says when the account can't load", async () => {
    setMockScenario("account", "error");
    await open("/you");
    expect(await screen.findByText("Couldn’t load your account")).toBeOnTheScreen();
  });
});

describe("My Voices", () => {
  const stubUpload = () =>
    setToolUploadIO({ readPart: async () => "file:///cache/part", putPart: async (_p, _u, onBytes) => (onBytes(1), { status: 200, etag: '"e1"' }), fileExists: () => true, load: async () => null, save: async () => {} });

  it("lists the catalogue, plays a sample, and opens voiceover with the chosen voice", async () => {
    const r = await open("/you/my-voices");
    expect(await screen.findByText("Voice library · 2 narrators")).toBeOnTheScreen();
    expect(screen.getByText("Female · British · Warm and upbeat")).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Play a sample of Brian" })).toBeNull(); // no preview
    await press("Play a sample of Aria");
    expect(await screen.findByRole("button", { name: "Stop a sample of Aria" })).toBeOnTheScreen();
    await press("Use Aria");
    await waitFor(() => expect(r.getPathname()).toBe("/create/ai-media"));
    expect(r.getSearchParams()).toEqual({ tab: "voiceover", voice: "aria" });
  });

  it("uses a cloned voice in a voiceover", async () => {
    const r = await open("/you/my-voices");
    await fireEvent.press(await screen.findByRole("button", { name: "Use Maya — natural in a voiceover" }));
    await waitFor(() => expect(r.getPathname()).toBe("/create/ai-media"));
    expect(r.getSearchParams()).toEqual({ tab: "voiceover", voice: "clone:cv_maya" });
  });

  it("clones an uploaded sample only with consent, up to the cap", async () => {
    stubUpload();
    pickDocument.mockResolvedValue({ canceled: false, assets: [{ name: "me.m4a", size: 900_000, mimeType: "audio/mp4", uri: "file:///me.m4a" }] });
    await open("/you/my-voices");
    expect(await screen.findByText("1 of 3 cloned voices")).toBeOnTheScreen();
    for (const name of ["Calm", "Hype"]) {
      await act(async () => press("Upload"));
      await fireEvent.changeText(await screen.findByLabelText("Voice name"), name);
      expect(screen.getByRole("button", { name: "Clone voice" })).toBeDisabled();
      await fireEvent.press(screen.getByRole("checkbox", { name: /permission to clone it/ }));
      await press("Clone voice");
      expect(await screen.findByText(name)).toBeOnTheScreen();
    }
    expect(await screen.findByText(/used all 3 voice slots/)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled();
  });

  it("says cloning is coming soon while the server has it switched off", async () => {
    setCloningEnabled(false);
    await open("/you/my-voices");
    expect(await screen.findByText(/Voice cloning is coming soon/)).toBeOnTheScreen();
    expect(screen.getByRole("button", { name: "Upload" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "Record" })).toBeDisabled();
  });

  it("renames and deletes a cloned voice", async () => {
    await open("/you/my-voices");
    await fireEvent.press(await screen.findByRole("button", { name: "Rename Maya — natural" }));
    await fireEvent.changeText(screen.getByLabelText("Voice name"), "Maya — warm");
    await press("Save");
    expect(await screen.findByText("Maya — warm")).toBeOnTheScreen();
    await press("Rename Maya — warm");
    await press("Delete voice");
    await press("Delete");
    expect(await screen.findByText("0 of 3 cloned voices")).toBeOnTheScreen();
  });
});

describe("Brand Kit", () => {
  it("refuses a colour that isn't hex, then saves one", async () => {
    await open("/you/brand-kit");
    await fireEvent.press(await screen.findByRole("button", { name: /^Accent colour #20d68a/ }));
    await fireEvent.changeText(screen.getByLabelText("Hex"), "green");
    await press("Save colour");
    expect(screen.getByText("Use a hex colour like #20d68a")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("radio", { name: "#facc15" }));
    await press("Save colour");
    expect(await screen.findByRole("button", { name: /^Accent colour #facc15/ })).toBeOnTheScreen();
  });

  it("uploads a new logo to Assets and points the kit at it", async () => {
    setToolUploadIO({ readPart: async () => "file:///cache/part", putPart: async (_p, _u, onBytes) => (onBytes(1), { status: 200, etag: '"e1"' }), fileExists: () => true, load: async () => null, save: async () => {} });
    pickDocument.mockResolvedValue({ canceled: false, assets: [{ name: "logo.png", size: 20_000, mimeType: "image/png", uri: "file:///logo.png" }] });
    await open("/you/brand-kit");
    await fireEvent.press(await screen.findByRole("button", { name: "Replace logo" }));
    expect(await screen.findByText("Logo updated.")).toBeOnTheScreen();
    jest.useRealTimers();
    // The kit holds the uploaded Assets image, never the phone's file path.
    expect((await getBrandKit())!.logoUrl).toMatch(/^asset:(?!file:)/);
  });

  it("marks watermark and intro/outro as coming soon, and offers to create a kit", async () => {
    await open("/you/brand-kit");
    expect(await screen.findAllByText("Coming soon")).toHaveLength(2);
    setMockScenario("brandKit", "empty");
    await open("/you/brand-kit");
    expect(await screen.findByText("No brand kit yet")).toBeOnTheScreen();
  });
});

describe("Credits and Subscription", () => {
  it("shows balances and activity, and no prices or packs (BILLING.md)", async () => {
    await open("/you/credits");
    expect(await screen.findByLabelText(/^AutoClip · Ep. 42, .+, minus 59 minutes$/)).toBeOnTheScreen();
    expect(screen.getByText(/refill each month, next on Mar 14, 2027/)).toBeOnTheScreen();
    expect(screen.queryByText(/\$\d/)).toBeNull();
    expect(screen.queryByText(/Credit packs|coming soon/)).toBeNull();
  });

  it("shows the plan with no price list, and cancels at the end of the period", async () => {
    await open("/you/subscription");
    expect(await screen.findByText("What’s included")).toBeOnTheScreen();
    // The server's live numbers, not the app's copy (COPY-T1).
    expect(screen.getByText("1,200 Clip Minutes and 320 AI credits a month")).toBeOnTheScreen();
    expect(screen.getByText("20 GB storage · 6-hour uploads")).toBeOnTheScreen();
    expect(screen.queryByText(/\/mo|Most popular/)).toBeNull();
    await press("Cancel subscription");
    await fireEvent.press(screen.getAllByRole("button", { name: "Cancel subscription" }).at(-1)!);
    expect(await screen.findByText("Ends on Mar 14, 2027 · then you move to Starter")).toBeOnTheScreen();
    await press("Keep my plan");
    expect(await screen.findByText("Renews on Mar 14, 2027")).toBeOnTheScreen();
  });

  it("explains when a cancelled plan can't renew again, without offering a new one", async () => {
    useRazorpayPlan();
    await open("/you/subscription");
    await fireEvent.press(await screen.findByRole("button", { name: "Cancel subscription" }));
    await fireEvent.press(screen.getAllByRole("button", { name: "Cancel subscription" }).at(-1)!);
    await fireEvent.press(await screen.findByRole("button", { name: "Keep my plan" }));
    expect(await screen.findByText(/can’t be switched back on for this plan/)).toBeOnTheScreen();
  });

  it("lists invoices and shares one as a PDF", async () => {
    await open("/you/subscription");
    expect(await screen.findByText("Studio plan")).toBeOnTheScreen();
    expect(screen.getByText(/₹14,999.00 · CL-2026-0107/)).toBeOnTheScreen();
    await press(/^Studio plan, .*Share the invoice$/);
    await waitFor(() => expect(Sharing.shareAsync).toHaveBeenCalledWith(expect.stringMatching(/Clipiro-CL-2026-0107\.pdf$/), { mimeType: "application/pdf", dialogTitle: "Clipiro-CL-2026-0107.pdf" }));
    // A purchase with no invoice can't be opened.
    expect(screen.getByLabelText(/^100 AI credits, .*Refunded$/)).toBeOnTheScreen();
  });
});

describe("Notifications", () => {
  it("filters, marks all read and opens a notification", async () => {
    const r = await open("/you/notifications");
    expect(await screen.findByText("12 clips are ready")).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole("button", { name: "Social" }));
    expect(screen.queryByText("12 clips are ready")).toBeNull();
    expect(screen.getByText("Posted to YouTube Shorts")).toBeOnTheScreen();
    await press("Mark all read");
    await waitFor(() => expect(screen.queryByRole("button", { name: "Mark all read" })).toBeNull());
    await press(/^Posted to YouTube Shorts/);
    await waitFor(() => expect(r.getPathname()).toBe("/social/scheduled-posts"));
  });

  it("opens one only the web can show on clipiro.com", async () => {
    await open("/you/notifications");
    await fireEvent.press(await screen.findByRole("button", { name: /^The team replied to your review/ }));
    expect(openURL).toHaveBeenCalledWith("https://clipiro.com/reviews/r1");
  });
});

describe("Settings", () => {
  it("saves a toggle and a language", async () => {
    await open("/you/settings");
    const toggle = await screen.findByRole("switch", { name: "Product news" });
    await fireEvent(toggle, "valueChange", true);
    await press("Language");
    await fireEvent.press(screen.getByRole("radio", { name: "Español" }));
    expect(await screen.findByText("Español")).toBeOnTheScreen();
    expect(screen.getByRole("switch", { name: "Product news" })).toBeChecked();
  });

  it("keeps defaults on the phone, where a new AutoClip run starts from them, and language on the server", async () => {
    await open("/you/settings");
    await fireEvent.press(await screen.findByRole("button", { name: /^Default aspect ratio/ }));
    await fireEvent.press(screen.getByRole("radio", { name: /^16:9/ }));
    await waitFor(() => expect(usePhonePrefs.getState().aspectRatio).toBe("16:9"));
    expect(useAutoClipDraft.getState().settings.aspectRatio).toBe("16:9");
    await press("Language");
    await fireEvent.press(screen.getByRole("radio", { name: "Español" }));
    await screen.findByText("Español");
    jest.useRealTimers();
    expect((await getSettings()).language).toBe("es");
  });

  it("opens security pages on the web", async () => {
    await open("/you/settings");
    await fireEvent.press(await screen.findByRole("button", { name: "API keys, opens clipiro.com" }));
    expect(openURL).toHaveBeenCalledWith("https://clipiro.com/dashboard?settings=api-keys");
  });

  it("deletes the account only with the right password", async () => {
    await open("/you/settings");
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    await fireEvent.changeText(screen.getByLabelText("Password"), "wrong-password");
    await fireEvent.press(screen.getAllByRole("button", { name: "Delete account" }).at(-1)!);
    expect(await screen.findByText("That password is incorrect")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Password"), "clipiro2026");
    await fireEvent.press(screen.getAllByRole("button", { name: "Delete account" }).at(-1)!);
    await waitFor(() => expect(useSession.getState().signedIn).toBe(false));
  });

  it("deletes an account with no password using an emailed code", async () => {
    useGoogleAccount();
    await open("/you/settings");
    await screen.findByRole("button", { name: /^Sessions, 2 devices/ }); // the account has loaded
    await fireEvent.press(await screen.findByRole("button", { name: "Delete account" }));
    await press("Email me a code");
    await fireEvent.changeText(await screen.findByLabelText("Code from your email"), "000000");
    await fireEvent.press(screen.getAllByRole("button", { name: "Delete account" }).at(-1)!);
    expect(await screen.findByText("That code is incorrect or expired")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Code from your email"), "123456");
    await fireEvent.press(screen.getAllByRole("button", { name: "Delete account" }).at(-1)!);
    await waitFor(() => expect(useSession.getState().signedIn).toBe(false));
  });
});

describe("Help and Legal", () => {
  it("filters questions by topic and search", async () => {
    await open("/you/help-support");
    expect(screen.getByText(/Credits pay for AI tools/)).toBeOnTheScreen();
    await press("Billing questions");
    expect(screen.queryByRole("button", { name: "What is a credit?" })).toBeNull();
    await press("Do you offer refunds?");
    expect(screen.getByText(/within 3 days of a purchase/)).toBeOnTheScreen();
    await press("Billing questions");
    await fireEvent.changeText(screen.getByLabelText("Search help articles"), "commercial");
    expect(screen.getByRole("button", { name: "Can I use clips commercially?" })).toBeOnTheScreen();
    expect(screen.queryByRole("button", { name: "Can I cancel anytime?" })).toBeNull();
  });

  it("sends a message to the team from the app", async () => {
    await open("/you/help-support");
    await press(/^Message us/);
    await fireEvent.press(screen.getByRole("radio", { name: "Billing or a refund" }));
    await fireEvent.changeText(screen.getByLabelText("Message"), "short");
    await press("Send");
    expect(await screen.findByText("Tell us a little more")).toBeOnTheScreen();
    await fireEvent.changeText(screen.getByLabelText("Message"), "My invoice shows the wrong GST number.");
    await press("Send");
    expect(await screen.findByText("Sent. We’ll reply to your account’s email.")).toBeOnTheScreen();
    expect(lastContactMessage()).toEqual({ subject: "billing", message: "My invoice shows the wrong GST number." });
  });

  it("opens policies on clipiro.com", async () => {
    await open("/you/legal");
    await press(/^Refund Policy/);
    expect(openURL).toHaveBeenCalledWith("https://clipiro.com/refund");
  });
});
