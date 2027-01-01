# USB entry layout, 5 points

All three tasks put a USB cable in the user's hands. Long connections at the cable entry add inductance. Fast changes in common-mode or discharge current can then produce larger voltage excursions.

- **3 points, connector grounds.** Score the fraction of USB-A and USB-C ground contacts with local copper to a same-net fill extending beyond 6 mm from the contact. Allow direct pours, plated contacts and vias. Shell bonding depends on the enclosure and is excluded.
- **2 points, clamp layout.** For each identified data clamp and port it serves, require a local connection on every shared data net and local fill access for every identified ground pad. The task rubrics handle line coverage. No identifiable clamp means unverified, not a claim that protection is absent.

Local means pad and via centers, track endpoints and arc midpoints within 3 mm for ground or 10 mm for a data connection. These review radii allow a short ground escape and room for a connector breakout. They are not path lengths or compliance limits. Missing evidence makes the affected check unverified for zero points.

The copper graph assumes through vias and uses saved fills. It cannot establish plane continuity beyond the landing, clamp ratings, current division or immunity. Trace return coverage belongs in signal routing. A switch-net bounding polygon includes empty space and does not measure the converter's commutation loop.
