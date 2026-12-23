# Harbor Coffee, the test shop in the demo video

An invented shop with real mistakes, so Anneal has something to find. Every customer is made up and the
"Stripe key" is random characters set when the shop is deployed. It never belonged to an account.

It reads three environment variables from its own throwaway Convex deployment:

- `SHOP_KEY`: the fake key
- `SHOP_TOKEN`: Anneal's ownership token
- `SHOP_FIXED`: set to `yes` for the repaired version
