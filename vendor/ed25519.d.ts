/** The small portion of the bundled upstream API used by ledger verification. */
export declare const ed25519: {
  Point: {
    fromBytes(bytes: Uint8Array, zip215: boolean): {
      assertValidity(): void;
      isTorsionFree(): boolean;
      isSmallOrder(): boolean;
    };
  };
  verify(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array, options: {zip215: boolean}): boolean;
};
