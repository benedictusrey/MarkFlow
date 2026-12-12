// "Never send to AI" is kept per document in a plain store; this makes reading it reactive, so a ribbon button or a
// dialog that shows it follows the switch.
import { ignores } from '../suggest/engine.svelte';

export const neverSendTick = $state({ n: 0 });

ignores.subscribe(() => {
  neverSendTick.n++;
});
