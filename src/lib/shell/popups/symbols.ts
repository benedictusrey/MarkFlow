// The characters of Insert > Special character. Each has an i18n key (`symbol.<id>`) for its name.
export const SYMBOLS: ReadonlyArray<readonly [id: string, char: string]> = [
  ['copyright', '©'], ['registered', '®'], ['trademark', '™'], ['section', '§'], ['paragraph', '¶'], ['degree', '°'],
  ['plusMinus', '±'], ['multiply', '×'], ['divide', '÷'], ['notEqual', '≠'], ['approx', '≈'], ['lessEqual', '≤'],
  ['greaterEqual', '≥'], ['infinity', '∞'], ['micro', 'µ'], ['pi', 'π'], ['sum', '∑'], ['root', '√'],
  ['enDash', '–'], ['emDash', '—'], ['ellipsis', '…'], ['bullet', '•'], ['middleDot', '·'], ['dagger', '†'],
  ['leftQuote', '“'], ['rightQuote', '”'], ['leftSingle', '‘'], ['rightSingle', '’'], ['guillemetLeft', '«'], ['guillemetRight', '»'],
  ['arrowLeft', '←'], ['arrowRight', '→'], ['arrowUp', '↑'], ['arrowDown', '↓'], ['arrowBoth', '↔'], ['doubleArrowRight', '⇒'],
  ['euro', '€'], ['pound', '£'], ['yen', '¥'], ['cent', '¢'], ['check', '✓'], ['cross', '✗'],
  ['star', '★'], ['heart', '♥'], ['alpha', 'α'], ['beta', 'β'], ['gamma', 'γ'], ['delta', 'δ'],
  ['lambda', 'λ'], ['omega', 'Ω'], ['noBreakSpace', ' '], ['superscriptTwo', '²'], ['superscriptThree', '³'], ['half', '½'],
];
