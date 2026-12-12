import type { Metadata } from 'next';
import { A, Contact, LegalPage, type LegalSection, List } from '@/components/site/pages/legal';

// La politique de confidentialité, publique (pied du site ; lien exigé par Google pour l'appli OAuth, et par le Chrome
// Web Store et addons.mozilla.org pour l'extension). Chaque phrase décrit le code en production : relire cette page quand
// on change un fournisseur, un droit, une durée de garde, ou ce que l'extension lit et envoie (page.test.ts épingle ce
// que les deux magasins exigent).

export const metadata: Metadata = {
  title: 'Privacy Policy',
  description:
    'How Leon collects, uses and protects your data, including the data you connect from Google and Microsoft.',
};

const SECTIONS: LegalSection[] = [
  {
    id: 'who-we-are',
    title: 'Who we are',
    body: (
      <>
        <p>
          Leon is a shared memory for teams. It connects to the tools your team already uses so you
          can search them, ask questions and get answers that cite their sources. In this policy,
          “Leon”, “we” and “us” mean the team that runs Leon at leonmemory.com. You can reach us at{' '}
          <Contact />.
        </p>
        <p>
          When your organization uses Leon, it decides which tools to connect and who joins its
          workspace. For the content of that workspace, your organization is the controller and Leon
          processes it on its behalf. For your account and for our website, Leon is the controller.
        </p>
      </>
    ),
  },
  {
    id: 'what-we-collect',
    title: 'What we collect',
    body: (
      <List>
        <li>
          <strong>Account information.</strong> Your name and email address, your organization, your
          role and your place in its organization chart. If you sign in with Google or Microsoft, we
          receive the basic profile they share (name, email address, picture). If you use a
          password, we keep only a hash of it.
        </li>
        <li>
          <strong>Content from the tools you connect.</strong> When you or your organization connect
          a tool, such as Gmail, Google Drive, Slack, GitHub, Notion or Linear, Leon imports what
          that connection can read (messages, files, pages, tickets, comments) with their details
          (authors, recipients, dates, links), so it can be searched. Leon also keeps the
          credentials each connection needs, encrypted.
        </li>
        <li>
          <strong>What you do in Leon.</strong> Your questions, your chats with Leon, the notes you
          save and your settings.
        </li>
        <li>
          <strong>Optional capture tools.</strong> If you install Leon’s command-line tool and agree
          to it, it sends Leon the coding sessions you choose to share, with the secrets it
          recognizes, such as API keys and tokens, masked before anything is sent. If you install
          Leon’s browser extension and agree to it, it sends Leon your claude.ai and ChatGPT
          conversations, as described in <A href="#browser-extension">Browser extension</A> below.
        </li>
        <li>
          <strong>Technical data.</strong> The IP address, browser and time of each request in our
          server logs, and error reports when something breaks.
        </li>
      </List>
    ),
  },
  {
    id: 'google',
    title: 'Data from Google',
    body: (
      <>
        <p>
          If you connect a Google account, Leon asks Google for full access, and only to the
          services you connect. It asks for these permissions now so that you will not need to
          approve again when Leon starts acting for you:
        </p>
        <List>
          <li>
            <strong>Gmail:</strong> read, compose, send and permanently delete email, and change
            basic settings such as filters, signature and vacation reply. Leon does not ask to
            manage forwarding or who can access your mailbox. Today, Leon reads your email messages
            and their details, such as sender, recipients, subject and date, and skips your drafts.
            Google alerts Leon as soon as an email arrives in your inbox, so that Leon imports it
            right away; these alerts contain no content, only your email address. If you turn on a
            Leon agent, it also writes reply drafts in your mailbox, sends one only when you click
            Send, moves an email to your Gmail trash only when you click Delete, and otherwise
            deletes only drafts it wrote. In a Leon conversation, when you ask, Leon prepares an
            email or the deletion of a conversation, and shows it to you: it sends that email, or
            moves that conversation to your Gmail trash, only when you click to confirm.
          </li>
          <li>
            <strong>Google Drive:</strong> see, create, edit, share and delete your files. Today,
            Leon only reads the files you can open, with their content and details, such as name,
            owner and dates.
          </li>
          <li>
            <strong>Google Calendar:</strong> read-only access to your events and their details,
            such as title, time, attendees and description.
          </li>
        </List>
        <p>
          Apart from these agent actions, Leon does not send, change or delete anything in your
          Google account. We will update this policy before it does.
        </p>
        <p>
          Leon uses this data only to provide its features to you: make it searchable, answer your
          questions with citations, and write your summaries and morning briefing. It is private to
          you in Leon: your colleagues do not see it in search results or in answers, unless you
          open it to them in Leon’s settings. On the Leon website, the managers above you in your
          organization chart can also read it, as described on our{' '}
          <A href="/security">Security page</A>.
        </p>
        <p>
          We do not sell Google user data and do not use it for advertising. We do not use it to
          develop, improve or train generalized AI or machine learning models, and we use AI
          providers only under terms or settings that do not let them train on it. No one at Leon
          reads it unless you ask us to (for example for support), security requires it (such as
          investigating abuse), the law requires it, or it has been aggregated and anonymized for
          internal operations. We share it only with the service providers listed below, and only to
          provide Leon’s features.
        </p>
        <p>
          Leon’s use and transfer to any other app of information received from Google APIs will
          adhere to the{' '}
          <A href="https://developers.google.com/terms/api-services-user-data-policy">
            Google API Services User Data Policy
          </A>
          , including the Limited Use requirements.
        </p>
        <p>
          You can disconnect Google at any time in Leon, or remove Leon’s access from your{' '}
          <A href="https://myaccount.google.com/permissions">Google Account</A>. “How long we keep
          data” below explains what happens to content already imported.
        </p>
      </>
    ),
  },
  {
    id: 'microsoft',
    title: 'Data from Microsoft',
    body: (
      <>
        <p>
          If you connect a Microsoft account, Leon asks Microsoft for full access, and only to the
          services you connect. It asks for these permissions now so that you will not need to
          approve again when Leon starts acting for you. With a work or school account, your
          organization’s Microsoft administrator approves Leon once for the whole organization.
        </p>
        <List>
          <li>
            <strong>Outlook:</strong> read, write, send and delete email, read and change your
            calendar, and read your mailbox settings, such as time zone and working hours. Leon does
            not ask to change your mailbox settings or rules, so it cannot forward your email.
            Today, Leon imports the email in your inbox and sent items, with details such as sender,
            recipients, subject and date, and your calendar events, except those marked personal,
            private or confidential. If you turn on a Leon agent, it also moves an email to your
            Outlook Deleted Items only when you click Delete. In a Leon conversation, when you ask,
            it moves a conversation to Deleted Items only when you click to confirm.
          </li>
          <li>
            <strong>OneDrive and SharePoint:</strong> read, create, edit and delete the files you
            can open, in your OneDrive and in the SharePoint sites you can access. Today, Leon only
            reads the PDF, Word, Excel, PowerPoint and text files of up to 10 MB in your OneDrive
            and in the document libraries of those sites, with their content and details, such as
            name, site, last editor and date. With a personal account, which has no SharePoint
            sites, it reads only your OneDrive.
          </li>
        </List>
        <p>
          If you connect Teams or Teams Chat, Leon also asks now for full access to what each one
          covers. Teams: read your teams, their channels, their members and their messages, and post
          in channels. Teams Chat: read, write and send messages in your chats, read and change your
          calendar, and read and manage your Teams meetings, with their transcripts, recordings and
          other meeting content. Teams and Teams Chat work only with a work or school account, once
          your organization’s Microsoft administrator has approved Leon; meeting transcripts also
          need your administrator to let apps read them.
        </p>
        <p>
          Today, from Teams, Leon imports the messages of your teams’ channels, including private
          channels and channels shared with other organizations. From Teams Chat, it imports your
          one-on-one, group and meeting chats, and the transcripts of the Teams meetings in your
          calendar, except meetings marked personal, private or confidential. It also reads who is a
          member of each channel and chat and who was invited to each meeting, to decide which
          colleagues can see them, and keeps only which members of your Leon workspace are among
          them. Apart from moving Outlook email to Deleted Items when you click Delete, Leon does
          not send, change or delete anything in your Microsoft account. We will update this policy
          before it does. Microsoft alerts Leon as soon as email arrives, you send email or your
          calendar changes, a message is posted in your chats or in your teams’ channels, or the
          transcript of a meeting you organize is ready, so that Leon imports it right away; these
          alerts contain no content, only where the change happened. Leon also checks Teams for
          anything missed, at most once a day.
        </p>
        <p>
          Leon uses this data in the same way and within the same limits as data from Google,
          described above: only to provide its features, never sold, never used for advertising or
          to train AI models. Your Outlook mail and calendar are private to you in Leon, unless you
          open them to colleagues in Leon’s settings. Teams keeps its own permissions: as in Teams,
          a chat, a channel or a meeting transcript can be read in Leon by the colleagues in your
          Leon workspace who are its members or were invited to the meeting, even if they have not
          connected Teams, and, on the Leon website, by the managers above them; the standard
          channels of public teams, by everyone in your Leon workspace. People from outside your
          organization in a shared channel or chat see nothing in Leon, but their messages are
          imported.
        </p>
        <p>
          You can disconnect Outlook, OneDrive, Teams or Teams Chat at any time in Leon. With a
          personal account, you can also remove Leon’s access from your{' '}
          <A href="https://account.live.com/consent/Manage">Microsoft account</A>; with a work or
          school account, your Microsoft administrator can remove it for the whole organization.
        </p>
      </>
    ),
  },
  {
    id: 'whatsapp',
    title: 'Data from WhatsApp',
    body: (
      <>
        <p>
          You can connect a WhatsApp Business number, never a personal WhatsApp account. Through
          Meta’s signup, you choose the WhatsApp Business account and the number Leon may read. From
          then on, Meta sends Leon each message this number receives, and each message you send from
          the WhatsApp Business app, with the name and phone number of the person you are talking to
          and the date. If the number is on the WhatsApp Business app and you accept on your phone,
          Meta also sends up to six months of past one-on-one chats; group chats are not included.
          For photos, videos and documents, Leon keeps only their caption and file name.
        </p>
        <p>
          Leon does not send, change or delete anything on WhatsApp. These conversations are private
          to the person who connected the number in Leon, unless they share the connection with
          their team or open them to colleagues in Leon’s settings, and, on the Leon website, can be
          read by the managers above them. Leon uses them in the same way and within the same limits
          as data from Google, described above. You can disconnect WhatsApp at any time in Leon, and
          remove Leon from your WhatsApp Business account in Meta Business Suite.
        </p>
      </>
    ),
  },
  {
    id: 'browser-extension',
    title: 'Browser extension',
    body: (
      <>
        <p>
          Leon’s browser extension saves your conversations on claude.ai and chatgpt.com to your
          Leon account. It works only on these two sites and reads nothing on other websites. It
          reads none of your conversations until you have accepted its consent screen (“I agree and
          continue”) and connected it to your Leon account, and none while capture is paused or
          turned off for that site.
        </p>
        <p>
          For each message you send on one of these sites, the extension sends Leon, at
          leonmemory.com:
        </p>
        <List>
          <li>the text of your message and of the reply;</li>
          <li>
            the identifiers the site gives the conversation and the two messages, so that an
            exchange is stored once and stays with its conversation;
          </li>
          <li>on ChatGPT, the title of the conversation, when ChatGPT sends one;</li>
          <li>which of the two sites it comes from, and the time it was captured.</li>
        </List>
        <p>
          Each message is cut at 20,000 characters. The extension never sends the address of the
          page, attachments, or the reasoning and tool calls of the AI model; the conversation
          identifier it sends can also appear in the conversation’s address. Before an exchange is
          stored in the extension or sent, the API keys and tokens it recognizes are masked, in the
          messages and in the title, and Leon masks them again when it receives them; a secret
          written in ordinary words may not be recognized. Until they are sent, captured exchanges
          wait in the extension’s storage in your browser. The extension never runs in private
          windows.
        </p>
        <p>
          <strong>How it reads them.</strong> A script of the extension runs in the claude.ai and
          chatgpt.com pages. It reads the messages you send and the replies the site sends back to
          your browser, as they arrive in the tab, only while you have accepted the consent screen,
          the extension is connected, and capture is neither paused nor turned off for that site. It
          stops reading as soon as it learns that one of these is no longer true; the rest of the
          time, the page’s calls pass through it unread. The claude.ai or chatgpt.com page could
          turn this reading on by itself, even then: the script would only read that page’s own
          calls, in your tab, and nothing would be kept or sent, because the extension checks these
          conditions again first. It changes nothing that the page shows, sends or receives. All of
          the extension’s code is in the package you install: it loads no code from elsewhere, and
          it calls no server other than leonmemory.com.
        </p>
        <p>
          <strong>Why, and who can read them.</strong> Leon stores and indexes your conversations so
          you can find them through search in Leon and get answers that use them. A captured
          conversation can be read by you, by the people you open your conversations to and, on the
          Leon website, by the managers above you: it isn’t shared with your team. To make them
          searchable, Leon sends passages of them to a search model, and to answer your questions
          and theirs, it may send relevant passages to the provider of its AI model, as described in{' '}
          <A href="#ai">AI processing</A>. <A href="#sharing">Who receives data</A>,{' '}
          <A href="#retention">How long we keep data</A> and <A href="#rights">Your rights</A> apply
          to these conversations as to the rest of your data.
        </p>
        <p>
          <strong>Connecting the extension.</strong> With “Sign in”, in the extension’s options, a
          window of your browser opens on leonmemory.com, where you sign in if needed and click
          “Authorize”. The extension creates its own token, and the page sees only a fingerprint of
          it. This token lets the extension do three things only: send your claude.ai and ChatGPT
          conversations to Leon, read your account’s name, email address and identifier and your
          workspace’s name and identifier (it shows you the workspace and the email address), and
          disconnect itself. It cannot read anything else in Leon.
        </p>
        <p>
          You can instead paste a personal token, created in Leon’s Settings, into the extension’s
          “Personal token” field. That token opens much more: almost all of Leon’s programming
          interface for your account, including reading what your account can see in Leon and
          writing notes.
        </p>
        <p>
          Either token is kept in the extension’s storage in your browser and sent to leonmemory.com
          with each call. Leon keeps only a hash of it (SHA-256) and its last four characters, which
          help you recognize it in Settings. Neither token expires: it works until it is revoked, or
          until you leave the workspace or delete your account.
        </p>
        <p>
          <strong>Your controls.</strong> In the extension, you can turn capture off for each site
          and pause it at any time: while a site is off or capture is paused, nothing is read or
          captured there and the exchanges already waiting are not sent. After “Sign in”, “Sign out”
          asks Leon to revoke the extension’s token, then deletes the token, the account it shows
          and the exchanges not yet sent from the extension, even if Leon does not answer; if Leon
          does not confirm, the extension tells you to disconnect it in Leon’s Settings. A pasted
          token is removed by emptying its field and saving; the extension never revokes it, so
          revoke it in Leon’s Settings if you no longer use it. In Leon’s Settings, under
          Assistants, the extension appears as “Browser extension”, and “Disconnect” revokes its
          token. Once Leon refuses its token, the extension learns it the next time it reaches Leon,
          normally within a minute. From then on it reads nothing until it is connected again, and
          the exchanges still waiting in it are sent only if the same account is connected again.
          Removing the extension from your browser does not revoke its token. None of this deletes
          what the extension already sent: it stays in Leon until it is deleted.
        </p>
        <p>
          <strong>Chrome Web Store.</strong> The use of information received from Leon’s browser
          extension will adhere to the{' '}
          <A href="https://developer.chrome.com/docs/webstore/program-policies/limited-use">
            Chrome Web Store User Data Policy
          </A>
          , including the Limited Use requirements.
        </p>
        <p>
          <strong>Firefox.</strong> When you install the extension, Firefox lists the data the
          extension requires in three categories, in Firefox’s words: “personal communications”, the
          text of your messages and of the replies; “website content”, what the extension reads from
          the two sites’ conversation calls (the page’s requests and the site’s replies), such as
          the identifiers and titles of conversations; and “authentication information”, your Leon
          token, sent to leonmemory.com with each call.
        </p>
      </>
    ),
  },
  {
    id: 'how-we-use',
    title: 'How we use data',
    body: (
      <>
        <List>
          <li>
            To provide Leon: import and index your tools, search them, answer your questions with
            citations, and write summaries and your morning briefing.
          </li>
          <li>
            To keep Leon secure: sign-in, access rules, abuse prevention, rate limits and error
            monitoring.
          </li>
          <li>To write to you about the service: invitations, account and security emails.</li>
          <li>To help you when you contact us.</li>
        </List>
        <p>
          We do not sell your data, we do not show ads, and we do not use your content to train AI
          models.
        </p>
        <p>
          If you are in the European Union or the United Kingdom, we rely on these legal bases: the
          contract with you or your organization, to provide Leon; our legitimate interest in
          keeping Leon secure and working; your consent, for the optional capture tools; and our
          legal obligations.
        </p>
      </>
    ),
  },
  {
    id: 'ai',
    title: 'AI processing',
    body: (
      <p>
        To answer a question or write a summary, Leon sends your question and the relevant passages
        to an AI model. To make content searchable, it sends passages to a search model that turns
        them into numbers. These models are run by Anthropic (Claude) and, through OpenRouter, by
        other providers, including Voyage AI for search. They receive the data to return a result;
        some keep it for a short time for abuse monitoring, as their terms allow. We use them only
        under terms or settings that do not let them train on your content.
      </p>
    ),
  },
  {
    id: 'sharing',
    title: 'Who receives data',
    body: (
      <>
        <p>
          Inside your organization, Leon applies the access rules described on our{' '}
          <A href="/security">Security page</A>: what a shared connection brings in is visible to
          the team, while your email, Google Drive, OneDrive and Slack are visible only to you, to
          the people you open them to and, on the Leon website, to the managers above you. Teams
          chats, channels and meeting transcripts are visible, as in Teams, to the colleagues who
          are their members, and, on the Leon website, to the managers above them.
        </p>
        <p>These service providers process data for us, only to run Leon:</p>
        <List>
          <li>Amazon Web Services: database hosting, in Frankfurt, Germany.</li>
          <li>Railway: application hosting.</li>
          <li>Anthropic: AI models.</li>
          <li>OpenRouter: access to other AI and search models, including Voyage AI.</li>
          <li>
            Pipedream: connection to some tools, such as Gmail, Google Drive and Slack, when they
            are connected through it.
          </li>
          <li>Resend: email delivery.</li>
          <li>Sentry: error monitoring, with sensitive fields removed before reports are sent.</li>
          <li>Cloudflare: domain name service for leonmemory.com.</li>
          <li>Google and Microsoft: sign-in, if you choose them.</li>
        </List>
        <p>
          We may also disclose data when the law requires it, or to protect the rights and safety of
          our users. If Leon’s operations move to another entity, for example in a reorganization or
          an acquisition, your data would move with them and stay protected by this policy.
        </p>
      </>
    ),
  },
  {
    id: 'location',
    title: 'Where data is stored',
    body: (
      <p>
        Our database is hosted in the European Union, in Frankfurt, Germany. Some of our providers,
        such as Anthropic and OpenRouter, process data in the United States. When data leaves the
        European Economic Area, the United Kingdom or Switzerland, we rely on the safeguards our
        providers offer, such as the European Commission’s standard contractual clauses.
      </p>
    ),
  },
  {
    id: 'retention',
    title: 'How long we keep data',
    body: (
      <List>
        <li>
          Your account information stays as long as your account exists. When you delete your
          account, we erase your name and email address at once.
        </li>
        <li>
          Content brought into a workspace belongs to the organization: it stays in the workspace
          after you leave. When the last member leaves, the workspace and everything in it are
          deleted.
        </li>
        <li>
          Disconnecting a tool stops new imports. What was already imported stays until it is
          deleted. Write to <Contact /> and we will delete the content imported from your own
          accounts, such as your Gmail, Google Drive, Outlook or Teams, within 30 days.
        </li>
        <li>
          Database backups are kept for 7 days, so deleted data can remain in a backup for up to 7
          days.
        </li>
        <li>
          Server logs and error reports are kept for a limited time, usually less than 90 days.
        </li>
      </List>
    ),
  },
  {
    id: 'rights',
    title: 'Your rights',
    body: (
      <>
        <p>
          Depending on where you live, you may have the right to access, correct, export or delete
          your personal data, to object to or restrict some uses of it, and to withdraw your consent
          at any time. To use these rights, write to <Contact />. We answer within 30 days. When the
          data belongs to your organization’s workspace, we may need to involve your organization.
        </p>
        <p>
          In the European Union or the United Kingdom, you can also complain to your data protection
          authority. If you live in California, we do not sell or share your personal information as
          the CCPA defines it, and we will not treat you differently for using your rights.
        </p>
      </>
    ),
  },
  {
    id: 'security',
    title: 'Security',
    body: (
      <p>
        Data travels encrypted (HTTPS). Our database is encrypted at rest, and the credentials of
        your connections are encrypted again with a separate key (AES-256-GCM). Each organization’s
        data is kept apart in the database, and Leon checks the permissions of the person asking
        before it shows anything. No system is perfectly secure: if a breach affects your data, we
        will tell you and the authorities as the law requires.
      </p>
    ),
  },
  {
    id: 'cookies',
    title: 'Cookies',
    body: (
      <p>
        Leon uses only the cookies it needs to work: some keep you signed in, one remembers your
        language, a short-lived one protects the step where you connect a tool, and one remembers
        the tools you picked while setting up your account. We do not use advertising or analytics
        cookies. Our website may show Google’s sign-in prompt, which loads from Google; Google’s
        privacy policy applies to it.
      </p>
    ),
  },
  {
    id: 'children',
    title: 'Children',
    body: (
      <p>
        Leon is a service for businesses. It is not meant for anyone under 16, and we do not
        knowingly collect their data.
      </p>
    ),
  },
  {
    id: 'changes',
    title: 'Changes to this policy',
    body: (
      <p>
        When we change this policy, we post the new version here and update its date. If a change
        matters, we tell you by email or in Leon before it applies.
      </p>
    ),
  },
  {
    id: 'contact',
    title: 'Contact',
    body: (
      <p>
        Questions or requests about your data: <Contact />.
      </p>
    ),
  },
];

export default function Page() {
  return (
    <LegalPage
      title="Privacy Policy"
      lead="How Leon collects, uses and protects your data, including the data you connect from Google and Microsoft. Last updated December 11, 2026."
      sections={SECTIONS}
    />
  );
}
