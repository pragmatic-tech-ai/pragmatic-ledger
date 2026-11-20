// sign-in.mu - the staff UI's sign-in, a small application of its own.
//
// LedgerBoot imports this only when the session probe failed (the host is
// down, say): staff sign in by OIDC only, so a signed-out visitor goes straight
// to the identity provider and never sees this page. LedgerSignInHost owns the
// shell's SignInPageViewModel; AppShellResources renders it (the reason, Sign
// in and Try again).

import Pragmatic from "@pragmatic-tech-ai/mural/resources/pragmatic"
import PragmaticDark from "@pragmatic-tech-ai/mural/resources/pragmatic"
import AppShellResources from "@pragmatic-tech-ai/pragmatic-app-shell"
import LedgerSignInHost from "./boot/ledger-sign-in-host.js"

Application [ Theme = Pragmatic, Scheme = PragmaticDark ] {
    .services: {
        LedgerSignInHost
    }

    resources: {
        merge AppShellResources

        ContentControl x:root [ Content = $service(LedgerSignInHost).Page ] { }
    }
}
