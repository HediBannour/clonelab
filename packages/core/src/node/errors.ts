/** An error the person can act on. The CLI and the MCP server show `message` and `hint` as they are. */
export class CloneLabError extends Error {
  readonly hint: string | undefined;
  constructor(message: string, hint?: string) {
    super(message);
    this.name = "CloneLabError";
    this.hint = hint;
  }
}

/** The page is behind a login, a paywall or a bot check. CloneLab stops there, by design. */
export class AccessGateError extends CloneLabError {
  constructor(what: string) {
    super(`This page is protected: ${what}. CloneLab never goes around an access control.`, "Take a screenshot of a page you are allowed to see and use analyze-image, or pick a public page.");
    this.name = "AccessGateError";
  }
}

/** The address belongs to this machine or to a private network. */
export class BlockedAddressError extends CloneLabError {
  constructor(host: string) {
    super(
      `${host} is on this machine or on a private network, so it was not opened.`,
      "To analyse your own local site, run the command line with --allow-private, or set CLONELAB_ALLOW_PRIVATE=1 for the MCP server.",
    );
    this.name = "BlockedAddressError";
  }
}
