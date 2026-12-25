import { Legal } from '../../components/Legal'
import { REPOSITORY } from '../../shell/Header'

export default function Terms() {
  return (
    <Legal page="terms" title="Terms of Use" updated="24 December 2026">
      <p>
        Enclose is an open-source project maintained by Glauber. These terms cover this
        website, the Enclose app as it is downloaded from the project’s releases, and the
        Enclose account and Enclose Cloud it offers, with the pages Enclose Cloud serves at{' '}
        <code>enclose.cloud</code>. Using any of them means you accept them.
      </p>

      <h2>The app is open source</h2>
      <p>
        The app’s code is under the{' '}
        <a href={`${REPOSITORY}/blob/main/LICENSE`}>GNU Affero General Public License, version 3</a>,
        with the added permission and the notes in{' '}
        <a href={`${REPOSITORY}/blob/main/NOTICE.md`}>NOTICE.md</a>. That license says what you
        may do with the code: use it, change it and pass it on. Nothing here takes any of that
        away, and where these terms and the license disagree about the software, the license
        is what counts.
      </p>
      <p>
        The name Enclose and its mark are not licensed with the code. A fork goes by a name
        and a mark of its own.
      </p>

      <h2>Your projects are yours</h2>
      <p>
        A project is a folder on your machine. The models, the files and what is said about
        them are yours and stay there, unless you back them up. The app needs no account.
      </p>
      <p>
        Versions of the app before 0.0.23 could back projects up to private repositories on
        your own GitHub account. What is there is yours too, kept by GitHub under its own
        terms.
      </p>

      <h2>Your account and Enclose Cloud</h2>
      <p>
        An Enclose account is optional. With one, you can back your projects up on Enclose
        Cloud, free, up to 5 GB for each account. What you back up stays yours: Enclose keeps
        it to give it back to you, and claims no right to it beyond that. The{' '}
        <a href="/privacy">privacy policy</a> says what is kept and where.
      </p>
      <p>
        Keep your sign-in to yourself, and one account for each person. You are responsible
        for what you back up: only what you have the right to keep, and nothing unlawful,
        harmful, or meant to get around the room each account has. An account used that way,
        or to attack or overload the service, may be suspended or deleted.
      </p>
      <p>
        Enclose Cloud is new. A backup can fall behind or fail, and files over 95 MB are not
        backed up, so do not make it the only copy of something that matters. The room each
        account has, and what is offered for free, may change; if the service is ever
        stopped, you will be told ahead of it where that can be done.
      </p>
      <p>
        You can delete your account at any time, in Settings, Account. That deletes it, and
        everything it kept on Enclose Cloud, for good.
      </p>

      <h2>Sharing</h2>
      <p>
        Sharing a group puts it on a page of its own on Enclose Cloud. Anybody with its link
        can see its models there, download its files, and add it to Enclose. Share only what
        you have the right to share. Sharing it lets Enclose keep it and show it to anyone
        with the link; what others may do with it beyond that is up to the license you give
        it, if you give one.
      </p>
      <p>
        Nothing you share may be unlawful, infringe anyone’s rights, or be made to harm the
        people who open it, such as code meant to damage their machine. Anybody can report a
        page. A share that breaks these terms may be taken down without notice, and a share
        taken down cannot be shared again; an account that keeps sharing such things may be
        suspended or deleted.
      </p>
      <p>
        You can stop sharing at any time, and deleting your account stops it too. The page
        and its files are then gone from Enclose Cloud, but what others already downloaded
        stays with them.
      </p>

      <h2>Opening what others made</h2>
      <p>
        A project from an Enclose file or a shared link comes with code: the Python that
        builds its models, and a firmware’s source. That code runs on your machine, with
        your permissions, once you trust it, and an agent may run it too. Enclose does not
        check what others share. Trust a project only if you trust where it came from.
      </p>

      <h2>Agents and their providers</h2>
      <p>
        Enclose works through coding agents that you install and sign in to yourself: Claude
        Code, Codex, Antigravity CLI, Grok or opencode. What you write, the pictures you attach and the files
        the agent reads go to the provider that agent uses, on your own subscription or
        account with it and under its terms. You pay them, not Enclose. Enclose is not
        affiliated with those providers, and they do not endorse it.
      </p>
      <p>
        An agent edits files and runs commands on your machine, with the permissions you give
        it. What it writes can be wrong. Read what it did before you rely on it, and keep a
        copy of work that matters, in git or elsewhere.
      </p>

      <h2>A model is not the thing</h2>
      <p>
        What the app shows is a model. It is no promise that a part fits, holds, or is safe
        to make or to use. Check sizes, tolerances and anything safety depends on yourself
        before you have something made.
      </p>
      <p>
        So is a circuit board. Its drawings, its Gerbers and its STEP file are no promise
        that the board works, meets a board house’s rules, or is safe to power. Check it
        before you order one. What the app says a board costs to have made is tscircuit’s
        estimate, not a board house’s quote: the price is the one the board house gives
        you. What you order from a board house is between you and them.
      </p>
      <p>
        So is a firmware. Flashing one to a board, or running its tests there, can leave the
        board unable to start, and can move or power what is wired to it. Check the wiring,
        the power and what the code does before you flash it, and keep people and anything
        fragile clear of what it drives. A secret you give a firmware, such as a Wi-Fi
        password, is kept on your machine and on the board, not by Enclose, which cannot
        get it back for you.
      </p>

      <h2>Early software</h2>
      <p>
        Enclose is an alpha. It can change without notice, stop working, or lose work. Do not
        make it the only place something important is kept.
      </p>

      <h2>Fair use</h2>
      <p>
        Use the site, the app and Enclose Cloud within the law. Do not use them to harm
        others, and do not attack or overload the site, Enclose’s server, or the services its
        downloads come from. Do not send Enclose’s server usage data that the app did not
        count. Do not use shared pages to send people malware, to spam, or to
        host files that have nothing to do with what is made in Enclose.
      </p>

      <h2>No charge</h2>
      <p>
        The app is free. If anything paid is ever offered, its price and terms will be shown
        before you buy.
      </p>

      <h2>No warranty</h2>
      <p>
        The site, the app and Enclose Cloud are provided as they are, with no warranty of
        any kind, as far
        as the law allows: none of merchantability, of fitness for a particular purpose, or
        of non-infringement. The license says the same of the code, in its sections 15 and
        16.
      </p>

      <h2>Limits of liability</h2>
      <p>
        As far as the law allows, the maintainer and the project’s contributors are not
        liable for any loss or damage that comes of using the site, the app or Enclose Cloud,
        or of not being able to: lost work, lost data, lost profit, or anything indirect or
        consequential. Where the law does not allow a limit, that limit does not apply.
      </p>

      <h2>What came from others</h2>
      <p>
        Some of what ships with the project is other people’s and stays under their terms.
        The robot arm in the examples, and on this site, is the SO-101 by TheRobotStudio,
        under the Apache License 2.0. Circuit boards are built with tscircuit, under the MIT
        License, which the app downloads when it builds the first one.{' '}
        <a href={`${REPOSITORY}/blob/main/NOTICE.md`}>NOTICE.md</a> has the rest.
      </p>

      <h2>Changes</h2>
      <p>
        These terms may be changed. The newest are always on this page, with the date they
        were last changed at the top.
      </p>

      <h2>Contact</h2>
      <p>
        Questions go to the project’s <a href={`${REPOSITORY}/issues`}>issues on GitHub</a>.
      </p>
    </Legal>
  )
}
