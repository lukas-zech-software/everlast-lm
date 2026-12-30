const RESET_AFTER_MS = 2400;

/** Every click has a visible effect: a confirmation, or the address itself when copying is not possible. */
export function wireCopyButton(
  button: HTMLElement,
  status: HTMLElement | null,
  copy: (text: string) => Promise<boolean>,
): void {
  let resetTimer: ReturnType<typeof setTimeout> | undefined;
  const say = (text: string) => {
    if (status) status.textContent = text;
  };
  const copyAddress = async (email: string) => {
    if (await copy(email)) {
      button.textContent = "Copied";
      button.dataset.copied = "true";
      say("Email address copied to clipboard.");
    } else {
      button.textContent = "Select email to copy";
      say(email);
    }
    clearTimeout(resetTimer);
    resetTimer = setTimeout(() => {
      button.textContent = "Copy email";
      delete button.dataset.copied;
      say("");
    }, RESET_AFTER_MS);
  };
  button.addEventListener("click", () => {
    const email = button.dataset.copyEmail;
    if (email) void copyAddress(email);
  });
}
