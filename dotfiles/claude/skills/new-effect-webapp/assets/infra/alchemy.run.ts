// Template: the Alchemy program with sealed state committed in infra/.alchemy/state/.
// Replace `providers` with the chosen provider's layer (for example `Cloudflare.providers()` from
// "@alchemy.run/cloudflare") and declare resources inside the Stack's Effect.gen.
import * as Alchemy from "alchemy";
import { passphraseEncryption } from "alchemy/State/PassphraseEncryption";
import { Effect, Layer } from "effect";

// Local state, encrypted with ALCHEMY_STATE_PASSPHRASE (read from the root .env through --env-file).
const sealedState = Alchemy.localState().pipe(
  Layer.provide(passphraseEncryption()),
);

// Alchemy.Stack only accepts `Layer<State, never>`: a missing or wrong passphrase stops the deploy.
// oxlint-disable-next-line anti-slop-effect/no-ordie-in-service-construction -- Alchemy's Stack API requires an infallible state layer.
const state = Layer.orDie(sealedState);

const providers = Layer.empty;

export default Alchemy.Stack(
  "__PROJECT__",
  { providers, state },
  // Declare resources here with Effect.gen once there are any; secrets come from
  // Config.Redacted("NAME") and reach resources as Redacted values.
  Effect.succeed({}),
);
