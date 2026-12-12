---
name: Session expiry behavior
description: Product rule for renewing active sessions and recovering safely when authentication expires.
---

Active authenticated sessions should be renewed while the user is working. When the server rejects an expired session, clear user-specific client state and return the user to sign-in with a clear explanation rather than showing empty protected data.

**Why:** A session expiry was mistaken for an API outage because protected requests returned 401 and the clients rendered empty results without an authentication recovery flow.

**How to apply:** Keep web and mobile behavior aligned. Do not treat server/network errors as proof that a session expired; only trigger sign-out recovery for authentication failures.
