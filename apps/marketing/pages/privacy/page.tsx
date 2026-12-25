import { Legal } from '../../components/Legal'
import { REPOSITORY } from '../../shell/Header'

export default function Privacy() {
  return (
    <Legal page="privacy" title="Privacy Policy" updated="24 December 2026">
      <p>
        Enclose is an open-source project maintained by Glauber. This page says what the
        Enclose app and this website send anywhere, and what they do not. In short: the app
        needs no account, your projects stay on your machine unless you back them up on
        Enclose Cloud, with an Enclose account, and the
        installed app counts how it is used, without your name, unless you switch that
        off. This website counts its visits, without cookies and without knowing whose they
        are.
      </p>

      <h2>Usage data from the app</h2>
      <p>
        The installed app counts how it is used, so that what is worked on next is what
        people use, and sends that count to Enclose&rsquo;s own server,{' '}
        <code>ingest.enclose.cloud</code>, and to nothing else. Run from a checkout of the
        source, it sends nothing.
      </p>
      <p>What is counted, each as an event with a few words and numbers:</p>
      <ul>
        <li>that the app was opened;</li>
        <li>
          that a project was added or removed, and whether it was new, an example, CAD files,
          a folder, an Enclose file or a shared group&rsquo;s link, and how many projects it
          held;
        </li>
        <li>
          that the code of projects opened from an Enclose file was trusted; and, once, how
          many projects were put in Enclose files as the app was updated;
        </li>
        <li>
          that a group was shared on Enclose Cloud or stopped being: whether it worked, whether
          it was an update, how many projects, how many megabytes and how long it took;
        </li>
        <li>
          that a project was moved to another group, a group renamed, or a change handed
          over by the agent to another project of the group: the agent, its model, the effort
          and the permissions;
        </li>
        <li>
          that a message was sent: the agent, its model, the effort and the permissions, how
          many parts and pictures went with it, and whether a circuit board was on screen;
        </li>
        <li>
          that a model was looked over, a new version of a project begun, made the main
          one or discarded, the saved versions cleared from the settings and how many, a
          change turned back, or a model or a circuit board saved, and
          whether a board was saved from its card or from PCB mode;
        </li>
        <li>
          that a circuit board made in detail in the background was done, stopped or failed:
          the agent, its model, the effort and the permissions, how long it took and how long
          it was at each of its steps, how many ways of routing it were tried, how long that
          took and whether one worked, how many programs its agent left running, and how many
          parts, nets, connections, vias, layers of
          copper and pieces of artwork it has;
        </li>
        <li>
          that what a circuit board costs to have made was worked out: whether as its Cost
          panel was opened or because you asked, for how many boards, whether it was done,
          and how long it took, never the board nor what it costs;
        </li>
        <li>
          that an assembly guide was asked for, written, opened, saved or removed, and how
          many steps it has;
        </li>
        <li>
          that a turn worked on a project’s firmware: how many times it was built, tested,
          checked, written to a board or listened to, how many builds failed, and how many
          releases were made, drafts given up, board changes raised or firmware brought in;
          and what you decided of a board change it raised; and that a secret its firmware
          reads was kept, taken away, or sent to a board, never its name nor what is in it;
        </li>
        <li>
          that a test was run on a board from its Test card on the project map, and whether
          it was Watch;
        </li>
        <li>
          that a board plugged in was ignored in a project on the project map, or shown
          there again, never which board;
        </li>
        <li>
          which features the view was put into (a section, the exploded view, parts shown
          alone or hidden, the blueprint, the assembly guides, a reference scene, a project’s
          own tools, a circuit board, the inspiration board, the project map) and how a circuit board was
          looked at (its technical view, its schematic, a layer of its copper, on a hand),
          and that the model was drawn in Render, a part given a material, the sounds
          turned off, the projects listed by when they were made or in your own order,
          a project that was not on screen drawn off screen for its agent to see, a project
          opened at once from the models kept in memory, or none kept there, or a message
          brought back with the up arrow, never what it says, once for a run of the app;
        </li>
        <li>
          that an agent was switched on or off, installed, signed in to or updated, that a
          newer version was looked for from the settings or an update fetched, and, in
          versions before 0.0.23, that GitHub was connected or disconnected, without which
          account;
        </li>
        <li>
          that an Enclose account was signed in to, signed out of or deleted, without which
          account, and how a backup on Enclose Cloud, or bringing projects back from it,
          went: whether it was done, stopped or failed, how many projects and files, how
          many megabytes, and how long it took.
        </li>
      </ul>
      <p>
        With every event go the app’s version, your operating system and its version, the
        kind of processor, and a random name made up for your installation the first time
        the app runs. That name is tied to no account, not even an Enclose account you are
        signed in to, and to nothing else about you.
      </p>
      <p>
        Enclose&rsquo;s server runs on{' '}
        <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare</a>. As any server
        does, it sees the address a request comes from; Cloudflare works out the country
        from it, and that country is kept with the events. The address is not kept, nor any
        log of the requests. To stop anyone filling it up, it counts how many requests an
        address sent in the last minute, and keeps that count no longer. The events are
        kept in Cloudflare&rsquo;s database in Western North America, and each is deleted
        two years after it happened. Only whoever runs Enclose reads them, to see how the
        app is used: which versions, agents, models and features. They are not sold or
        shared.
      </p>
      <p>
        Versions of the app before 0.0.29 sent the same count to{' '}
        <a href="https://posthog.com/privacy">PostHog</a> instead, which keeps what it is
        sent in the United States, and works out from the address roughly where it came
        from: a country and a city. Those versions still do, until they are updated.
        What they sent is copied from PostHog to Enclose&rsquo;s own server too, now and
        then, and kept there as above: the count and the country, not the city, each
        deleted two years after it happened.
      </p>
      <p>
        Nothing of a project is sent: not its name, its files, or where it is kept. Nothing
        said in a message or in an answer to one. Nothing of what a part, a group or a
        conversation is called.{' '}
        <a href={`${REPOSITORY}/blob/main/docs/usage-data.md`}>The full list</a> is with the
        app’s documentation.
      </p>
      <p>
        To switch it off: Settings, General, Usage data. Switched off, nothing more is
        counted, and what was waiting to be sent is not sent. Started with the{' '}
        <code>DO_NOT_TRACK</code> environment variable set to <code>1</code>, the app
        counts nothing, whatever that setting says. The name made up for your
        installation is in <code>analytics-id</code>, in{' '}
        <code>~/Library/Application Support/Enclose</code> on a Mac and in{' '}
        <code>~/.config/Enclose</code> on Linux. Delete it and the app makes up another the
        next time it has something to send.
      </p>

      <h2>What goes to an agent’s provider</h2>
      <p>
        The app works through a coding agent you installed and signed in to yourself: Claude
        Code, Codex, Antigravity CLI, Grok or opencode. What you write, the pictures you attach and the project
        files the agent reads go to the provider that agent uses (for opencode, the model
        provider you set it up with), as they would if you ran the agent in a terminal. That
        is between you and that provider, under its privacy policy and your own subscription
        or account with it. None of it goes to the Enclose project.
      </p>
      <p>
        Where Claude Code is installed, the app also asks its quickest model to do a few
        small things, whichever agent a conversation is with: to sum up a long message in
        the few words its card has room for, to name a group of parts you put together, and
        to write what each turn changed in the project’s history. For that it sends the
        message, what the parts and groups are called, or what was asked, what was said back
        and which files changed. That goes to Anthropic, on your Claude Code subscription,
        as the rest of what Claude Code sends does.
      </p>

      <h2>What the app fetches from GitHub</h2>
      <p>
        The app looks for its newer versions on GitHub and downloads them from there (on
        Linux, the AppImage does; a deb, rpm or pacman install looks for none), and downloads
        an example project from there when you ask for one. GitHub sees those
        requests and the address they come from, under{' '}
        <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">
          its own privacy statement
        </a>
        .
      </p>

      <h2>Python</h2>
      <p>
        Models are built with Python and build123d. Where your machine has no Python with
        build123d, the app makes one of its own, once: it downloads{' '}
        <a href="https://docs.astral.sh/uv/">uv</a> from GitHub, which downloads Python from
        GitHub and build123d and what it needs from{' '}
        <a href="https://pypi.org">the Python Package Index</a>. Those see what is asked for
        and the address it comes from, and nothing of your projects.
      </p>

      <h2>Backups to GitHub, in earlier versions</h2>
      <p>
        Versions of the app before 0.0.23 could back projects up to your own GitHub account,
        if you connected it in Settings, Connections: each project to a private repository
        of its own, called <code>enclose-</code> and the project’s name, pushed to after
        every change, through Enclose’s GitHub app. From 0.0.23 the app does not, and
        forgets the GitHub sign-in it kept the first time it opens. The repositories it made
        stay on GitHub, yours to keep or delete, under{' '}
        <a href="https://docs.github.com/en/site-policy/privacy-policies/github-general-privacy-statement">
          GitHub’s own privacy statement
        </a>
        ; you can remove Enclose’s app from your account in GitHub’s settings, under
        Applications.
      </p>

      <h2>Your Enclose account</h2>
      <p>
        An account is not needed to use the app. You can make one in Settings, Account, to
        back your projects up on Enclose Cloud. Signing in happens on a page of Enclose’s
        own server, <code>enclose.cloud</code>, which runs on{' '}
        <a href="https://www.cloudflare.com/privacypolicy/">Cloudflare</a>.
      </p>
      <p>
        You sign in with a code sent to your email, or with Google or Apple. A code is sent
        through <a href="https://resend.com/legal/privacy-policy">Resend</a>, which sees your
        email address and the code. Before one is sent, Cloudflare’s Turnstile checks, in
        the page, that a person asked for it; it looks at signals from your browser to do
        that, under Cloudflare’s privacy policy. Signing in with Google or Apple, they tell
        Enclose your email address and your name, and Google a link to your picture; Apple
        may give an address of its own that forwards to yours instead, if you ask it to.
        What they hand over to sign you in is used for that and not kept.
      </p>
      <p>
        Signing in, in the browser, leaves a cookie on <code>enclose.cloud</code> that keeps
        you signed in there, so that a shared page can say as whom. It is used for nothing
        else, and the app does not use it: it keeps a sign-in of its own.
      </p>
      <p>What the server keeps of an account:</p>
      <ul>
        <li>your email address, your name and, from Google, the link to your picture;</li>
        <li>which ways you sign in (the code, Google, Apple), and what Google or Apple calls you;</li>
        <li>
          for each place you are signed in, when the sign-in began and when it runs out, and
          the address and browser it began from;
        </li>
        <li>
          a code sent to you, kept as a hash, for the ten minutes it works; and for a minute,
          how many codes an address asked for, to slow anyone sending many.
        </li>
      </ul>
      <p>
        It is kept in Cloudflare’s database in Western North America. The app keeps what
        signs it in on your machine, sealed by the system: with the macOS keychain, or on
        Linux with its password store, such as GNOME Keyring or KWallet. Deleting
        your account, in Settings, Account, deletes all of it and everything backed up with
        it, at once.
      </p>

      <h2>Shared projects</h2>
      <p>
        A group you share is kept on Enclose Cloud with your account, as your backups are:
        its projects&rsquo; files, but for what never leaves your machine (their history and
        conversations, <code>.env</code> files and firmware secrets), and the files its page
        draws the models from. Anybody with its link can see the page and download it. The
        page shows the group&rsquo;s and projects&rsquo; names, never your email or name.
        Stopping sharing, or deleting your account, deletes it. Reporting a page sends what
        is written in the report, with an email address if one is given, to Enclose, to look
        into; it is kept with the page and deleted with it. Enclose reads reports in a
        channel of its own on <a href="https://slack.com/trust/privacy/privacy-policy">Slack</a>,
        where each report is posted with the page’s link and name and the email address of
        the account that shared it.
      </p>
      <p>
        A shared page loads nothing from anywhere but <code>enclose.cloud</code>, and sets no
        cookie for anybody not signed in. As any server does, Enclose’s server sees the
        address each request comes from and the browser it comes from, and Cloudflare keeps
        its logs of them for up to a week. How often a page is seen is not counted. Each
        time a group is downloaded, by Add to Enclose or as its Enclose file, the server
        keeps when it was, and nothing of who or from where, so that Enclose can see how
        many times each group is downloaded. That count is shown to nobody else. When a
        share is stopped, or its account deleted, the times of its downloads are kept with
        nothing to say which share they were of, and only add to how many there were in
        all.
      </p>

      <h2>Firmware secrets</h2>
      <p>
        A secret a board’s firmware needs, such as a Wi-Fi password or a key, is pasted into
        a box of its own in the conversation when the agent asks for it. It stays on your
        machine, sealed by the system as above, and goes only to the board, over USB, which
        keeps it in its own memory: only a board plugged in over USB that runs the firmware
        it is for. The app never gives it to the agent, and never sends it to Enclose Cloud
        or to Enclose, nor keeps it in the project; once it is kept, it is cleared from the
        clipboard it was pasted from, and where a board says it, the app shows [secret] in
        its place. But the agent writes the code that uses it, so give a secret only to a
        firmware you trust, and never a password to one of your accounts. On a Mac, only
        Enclose may unseal it without asking you; on Linux, other programs you run can
        unseal what the password store keeps, as they can anything else in it. A board
        keeps it unencrypted, as most do: anyone with the board in hand can read it,
        unless its chip’s flash is encrypted. You can see which are kept, and remove them,
        from the firmware’s card on the project map.
      </p>

      <h2>Enclose Cloud</h2>
      <p>
        Only if you back up, from Settings, Account. Then each project you back up goes to
        Enclose Cloud: its files, but those its <code>.gitignore</code> leaves out (as what
        the model’s build makes, which is made again from the rest; what a circuit board’s
        build makes is kept) and any over 95 MB; and its name. Your conversations and your
        settings are not sent. Each file is sent once, under a fingerprint of its contents
        (SHA-256), and each time a project has changed, which files it had then is kept as
        well, so that its last 30 versions are kept too. While the app is open, it backs up
        again every 15 minutes.
      </p>
      <p>
        The files are kept in Cloudflare’s storage (R2) in Western North America, encrypted
        there as everything Cloudflare stores is, and reached only with your account. They
        are not encrypted end to end: Enclose’s server reads what it is sent. Nobody looks at
        them but to keep the service running, or where the law requires it.
      </p>
      <p>
        A project you delete in Settings, Account, is removed from Enclose Cloud with every
        file no other project of yours has, and from its group’s share page; its folder goes
        to your Trash. Hiding a project from the sidebar changes none of this: it stays
        backed up. Deleting your account removes everything it kept there.
      </p>

      <h2>Circuit boards</h2>
      <p>
        Boards are built with <a href="https://tscircuit.com">tscircuit</a>’s command line,
        which the app downloads from npm the first time it builds one. A board is laid out
        and routed on your machine. While it is built, tscircuit downloads the footprints
        and 3D models of the parts on it, from its own servers and from those of the parts’
        makers and EasyEDA. The checks of a board built in detail look each of its parts up
        by its JLCPCB number, in tscircuit’s copy of JLCPCB’s catalogue and, for a part that
        copy does not have, in JLCPCB’s own parts search; the app does the same for a part
        you pick out on a board’s schematic, and an agent looking for a part may ask
        tscircuit’s search of JLCPCB’s stock. Working out what a board costs to have made,
        in PCB mode, looks its parts up in tscircuit’s copy as well; the rest of that is
        reckoned on your machine. Those see what is asked for and the address it comes
        from, not the board. tscircuit’s own usage counting is switched off when the
        app builds with it.
      </p>

      <h2>What stays on your machine</h2>
      <p>
        Your conversations and your settings are kept on your machine and nowhere else, and
        so are your projects, unless you back them up on Enclose Cloud. So are the copies of
        a project the app keeps for its versions and for undo, which it clears after the
        days set in its settings. Removing a project
        from the app forgets what was said about it, and leaves its folder, and its backup
        on Enclose Cloud where there is one.
      </p>

      <h2>This website</h2>
      <p>
        This site sets no cookies and shows no advertising. Its fonts and its pictures are
        served from the site itself. The host that serves it keeps the ordinary logs a web
        server keeps: the address a request came from, the browser, the page asked for, and
        when.
      </p>
      <p>
        It counts its visits with{' '}
        <a href="https://www.simpleanalytics.com">Simple Analytics</a>, which is made to
        count without knowing who is visiting. It sets no cookie, puts nothing on your
        device, and keeps no IP address, so there is nothing to tell one visitor from
        another by.
      </p>
      <p>What it keeps of a visit:</p>
      <ul>
        <li>the page looked at, and the page that linked to it;</li>
        <li>the kind of browser, system and device, and the size of the screen and window;</li>
        <li>the browser’s language, and a country worked out from its time zone;</li>
        <li>how long the page was open, and how far down it was scrolled.</li>
      </ul>
      <p>
        Simple Analytics keeps that on servers in the Netherlands, and{' '}
        <a href="https://docs.simpleanalytics.com/what-we-collect">says more of it</a>{' '}
        itself. A visit is counted whether or not your browser asks not to be tracked,
        because nothing that is kept says who you are. A content blocker stops it.
      </p>
      <p>
        To point its download buttons at the newest release, the page asks GitHub which one
        that is, from your browser, and the download itself comes from GitHub. It asks
        GitHub the same way how many stars the project has. GitHub sees those requests as
        it sees the app’s.
      </p>

      <h2>What is not done</h2>
      <p>
        Nothing is sold, nothing is shared for advertising, and nothing you make or say is
        used to train a model by this project. What an agent’s provider does with what you
        send it is in that provider’s own policy.
      </p>

      <h2>Your choices</h2>
      <p>
        The project cannot tell which events came from you: it has no name or account to
        find them by. You can stop them at any time with the switch above, and deleting{' '}
        <code>analytics-id</code> cuts what is sent afterwards off from what was sent before.
        An Enclose account, and all it keeps on Enclose Cloud, you can delete yourself, at
        any time, in Settings, Account.
        Depending on where you live you may have rights over personal data held about you,
        to see it, correct it or have it deleted. Ask through the contact below.
      </p>

      <h2>Children</h2>
      <p>
        Neither the site nor the app is meant for children under 13, and nothing is
        knowingly collected from them.
      </p>

      <h2>Changes</h2>
      <p>
        This page may be changed as the app does. The newest is always here, with the date
        it was last changed at the top.
      </p>

      <h2>Contact</h2>
      <p>
        Questions go to the project’s <a href={`${REPOSITORY}/issues`}>issues on GitHub</a>.
        If yours should not be written in public, say only that there and the maintainer
        will find another way to hear it.
      </p>
    </Legal>
  )
}
