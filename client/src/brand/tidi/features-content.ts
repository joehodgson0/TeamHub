export interface FeatureGuide {
  id: string;
  title: string;
  summary: string;
  description: string;
  steps: string[];
  roles: string[];
  videoSrc: string;
  posterSrc: string;
  captionsSrc: string;
  videoLabel: string;
}

export const featureGuides: FeatureGuide[] = [
  {
    id: "registration",
    title: "Registration, trialists and consent",
    summary: "Start a child as a trialist, complete registration and record policy consent.",
    description:
      "Families can start a child’s journey as a trialist, complete the registration record, and record consent against the club’s current policies. Coaches and club staff can see who is still waiting on forms or permissions, then promote a trialist to a full member when the record is ready.",
    steps: [
      "Create an account, then add your child with the team code from the club.",
      "Open the child’s registration record and complete the player details.",
      "Review each required policy and record consent for that child.",
      "Club staff review the trialist and promote the player when registration is complete.",
    ],
    roles: ["Parent", "Coach", "Secretary", "Welfare officer", "Club manager"],
    videoSrc: "/features/01-registration.mp4",
    posterSrc: "/features/01-registration.jpg",
    captionsSrc: "/features/01-registration.vtt",
    videoLabel: "Demo of TiDI registration, trialist status and policy consent using made-up club data",
  },
  {
    id: "memberships",
    title: "Membership packages and online payments",
    summary: "Publish membership packages, collect instalments and keep a payment history.",
    description:
      "Clubs publish membership packages with a clear price and billing rhythm. Parents choose a package for their child, pay the first instalment online, and can save a card with consent so later due amounts can be collected. Payment history keeps a record of each instalment, and a Stripe receipt is available when the card payment provides one.",
    steps: [
      "Club staff create a membership package and publish it for families.",
      "A parent selects the package for their child from Memberships or the registration record.",
      "Pay the first instalment, and optionally save a card with consent for later due amounts.",
      "Open Payments to review the history and any available receipt.",
    ],
    roles: ["Parent", "Finance", "Club manager"],
    videoSrc: "/features/02-memberships.mp4",
    posterSrc: "/features/02-memberships.jpg",
    captionsSrc: "/features/02-memberships.vtt",
    videoLabel: "Demo of TiDI membership packages, instalments and payment history using made-up club data",
  },
  {
    id: "kit-shop",
    title: "Kit shop and orders",
    summary: "Order club kit with sizes, personalisation and squad-number printing.",
    description:
      "Parents order club kit for a linked child, choosing a size and any personalisation the club has enabled, including initials, a name, or the child’s approved squad number. Staff keep the catalogue up to date, follow each order through payment and collection, and can export a supplier file when kit needs to be printed.",
    steps: [
      "A parent opens Kit shop, chooses the child, and picks an item and size.",
      "Add personalisation, including squad-number printing when the club allows it.",
      "Place the order and complete payment.",
      "Staff review Kit orders, update fulfilment, and export the supplier list.",
    ],
    roles: ["Parent", "Secretary", "Finance", "Club manager"],
    videoSrc: "/features/03-kit-shop.mp4",
    posterSrc: "/features/03-kit-shop.jpg",
    captionsSrc: "/features/03-kit-shop.vtt",
    videoLabel: "Demo of the TiDI kit shop, sizes, personalisation and orders using made-up club data",
  },
  {
    id: "squad-numbers",
    title: "Squad numbers",
    summary: "Request, approve and manage unique squad numbers for each team and season.",
    description:
      "Each team keeps a unique set of squad numbers for the current season. Parents can request an available number for their child, and assigned coaches or club managers can reserve, approve, amend or release numbers so the squad list stays tidy.",
    steps: [
      "Open Squad numbers and choose the team.",
      "A parent searches the available numbers and sends a request for their child.",
      "A coach or club manager approves, amends or releases the number.",
      "The approved number then appears for that child for the current season.",
    ],
    roles: ["Parent", "Coach", "Secretary", "Club manager"],
    videoSrc: "/features/04-squad-numbers.mp4",
    posterSrc: "/features/04-squad-numbers.jpg",
    captionsSrc: "/features/04-squad-numbers.vtt",
    videoLabel: "Demo of TiDI squad-number requests and approvals using made-up club data",
  },
  {
    id: "calendar",
    title: "Club calendar, events, availability and attendance",
    summary: "See club and team events, mark availability and record attendance.",
    description:
      "The club calendar brings together club-wide events, team sessions and fixtures in one list. Parents mark availability for their child before the event begins, and the assigned coach records attendance once the session is under way.",
    steps: [
      "Open Club calendar to see upcoming club and team events.",
      "A parent marks their child as available or unavailable before the start time.",
      "The assigned coach records who attended.",
      "Club managers can add a club-wide event when the whole club needs to know.",
    ],
    roles: ["Parent", "Coach", "Secretary", "Club manager"],
    videoSrc: "/features/05-calendar.mp4",
    posterSrc: "/features/05-calendar.jpg",
    captionsSrc: "/features/05-calendar.vtt",
    videoLabel: "Demo of the TiDI club calendar, availability and attendance using made-up club data",
  },
  {
    id: "messages",
    title: "Messages",
    summary: "Read club notices, team updates, match reports, alerts and attendance requests in one inbox.",
    description:
      "Messages is the single inbox for club notices, team updates, match reports, urgent alerts and attendance requests. Families read what has been sent to them, and staff send to the club, selected teams, specific children or membership families according to their role.",
    steps: [
      "Open Messages to read the inbox and the team and club feed.",
      "Staff compose a notice, team update, match report, urgent alert or attendance request.",
      "Choose who should receive it, then send.",
      "Parents open the message in the same inbox, including any linked event.",
    ],
    roles: ["Parent", "Coach", "Secretary", "Welfare officer", "Finance", "Club manager"],
    videoSrc: "/features/06-messages.mp4",
    posterSrc: "/features/06-messages.jpg",
    captionsSrc: "/features/06-messages.vtt",
    videoLabel: "Demo of the TiDI Messages inbox using made-up club data",
  },
  {
    id: "match-results",
    title: "Match results",
    summary: "Record match scores and see recent results on the dashboard.",
    description:
      "After a fixture, the assigned coach can record the score and, where needed, player goals and assists. Full-member families and staff then see recent results on the dashboard and against the match in the club calendar.",
    steps: [
      "Open Club calendar and find the completed fixture.",
      "The assigned coach records the home and away score.",
      "Add player goals and assists if the club wants them on the result.",
      "Recent results then appear on the dashboard for that team.",
    ],
    roles: ["Parent", "Coach", "Club manager"],
    videoSrc: "/features/07-match-results.mp4",
    posterSrc: "/features/07-match-results.jpg",
    captionsSrc: "/features/07-match-results.vtt",
    videoLabel: "Demo of TiDI match results on the calendar and dashboard using made-up club data",
  },
  {
    id: "staff-roles",
    title: "Staff roles and permissions",
    summary: "Give parents, coaches and club staff the access that matches their role.",
    description:
      "Club access follows the job each person actually does. Parents see their own children, coaches work with the teams assigned to them, and secretaries, welfare officers, finance staff and club managers each receive the club-wide tools that match their responsibilities.",
    steps: [
      "A club manager opens Staff roles.",
      "Assign coach, secretary, welfare officer or finance to someone already in the club.",
      "When assigning a coach, choose one or more teams.",
      "Each person then sees only the records and actions that role allows.",
    ],
    roles: ["Parent", "Coach", "Secretary", "Welfare officer", "Finance", "Club manager"],
    videoSrc: "/features/08-staff-roles.mp4",
    posterSrc: "/features/08-staff-roles.jpg",
    captionsSrc: "/features/08-staff-roles.vtt",
    videoLabel: "Demo of TiDI staff roles and permissions using made-up club data",
  },
  {
    id: "admin-dashboard",
    title: "Admin dashboard and exports",
    summary: "Review live club totals, work queues and scoped CSV exports.",
    description:
      "The administration dashboard gives club staff a live view of members, trialists, registrations, squad-number requests, events, fees and kit orders. Staff can filter by team, programme and season, open the matching record from a work queue, and export a CSV that stays within their field scope.",
    steps: [
      "Open Administration and choose the club, team, programme or season filters.",
      "Review the summary totals and work queues.",
      "Open a queue item to continue the matching record.",
      "Export the permitted CSV when a report is needed.",
    ],
    roles: ["Coach", "Secretary", "Welfare officer", "Finance", "Club manager"],
    videoSrc: "/features/09-admin-dashboard.mp4",
    posterSrc: "/features/09-admin-dashboard.jpg",
    captionsSrc: "/features/09-admin-dashboard.vtt",
    videoLabel: "Demo of the TiDI administration dashboard and exports using made-up club data",
  },
  {
    id: "policies",
    title: "Policies",
    summary: "Publish versioned policies and collect consent for each child.",
    description:
      "Clubs publish versioned policies, mark which ones are required, and ask families to respond for each child. When a policy is updated, outstanding re-acceptances stay visible so consent records remain current.",
    steps: [
      "A club manager or secretary opens Policies and publishes a policy.",
      "Parents review the current version on the child’s registration record and record a response.",
      "Staff can see who still needs to accept a required policy.",
      "Publish a new version when the wording changes, then collect fresh responses.",
    ],
    roles: ["Parent", "Secretary", "Club manager"],
    videoSrc: "/features/10-policies.mp4",
    posterSrc: "/features/10-policies.jpg",
    captionsSrc: "/features/10-policies.vtt",
    videoLabel: "Demo of TiDI club policies and consent responses using made-up club data",
  },
];
