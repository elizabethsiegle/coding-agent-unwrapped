import { publicShare } from "@/data/unwrappedPublicity"
import { PUBLICITY_LIMIT, PUBLICITY_WINDOW_LABEL } from "@/data/unwrappedQueries"

import { CardFrame, Headline, StatRows, Sub, type UnwrappedCardProps } from "./CardFrame"

/** "two of nine" reads better than "2/9" in a sentence, up to the point it stops helping. */
function repoCountLine(publicCount: number, totalCount: number): string {
  if (totalCount === 0) return "No repositories with sessions in this window."
  if (publicCount === 0) return `None of your ${totalCount} repositories is public.`
  if (publicCount === totalCount) {
    return totalCount === 1
      ? "Your one repository is public."
      : `All ${totalCount} of your repositories are public.`
  }
  return `${publicCount} of your ${totalCount} repositories are public.`
}

/**
 * What a stranger would get. The one card that counts what is held back, and the only one
 * entitled to: these are your own figures about your own repositories, shown to you, which is
 * the question you have to be able to answer before deciding whether to share anything.
 *
 * The copy describes what somebody outside your repositories can reach today. It must not
 * promise anything about a deck opened under a handle: no such page exists, and the endpoint
 * behind one is still unresolved.
 */
export function PublicityCard({ profile }: UnwrappedCardProps) {
  const { publicity } = profile
  const repoTotal = publicity.publicRepos.length + publicity.privateRepos.length
  const share = Math.round(publicShare(publicity) * 100)
  // A share drawn from a capped list is a sample, not the window's figure, and this deck's whole
  // claim is that its numbers are checkable. The card says which one the reader is looking at.
  const sampleNote = publicity.isPartial
    ? ` These figures count the ${PUBLICITY_LIMIT} sessions the read returned, which is its cap, so they are a sample of the window rather than all of it.`
    : ""

  const rows = publicity.isUnavailable
    ? [{ label: "Sessions read", value: "not read" }]
    : [
        {
          label: "Sessions in public repos",
          value: `${publicity.sessions.inPublicRepos} of ${publicity.sessions.total}`,
        },
        {
          label: "Checkpoints in public repos",
          value: `${publicity.checkpoints.inPublicRepos} of ${publicity.checkpoints.total}`,
        },
        { label: "Public repos", value: String(publicity.publicRepos.length) },
        { label: "Private repos", value: String(publicity.privateRepos.length) },
        ...(publicity.isPartial
          ? [{ label: "Read capped at", value: `${PUBLICITY_LIMIT} sessions` }]
          : []),
        {
          label: "Shared from a private repo",
          value: String(publicity.sharedFromPrivateRepos),
        },
      ]

  return (
    <CardFrame
      label="What's public"
      index={9}
      mark="circle"
      colour="green"
      proof={
        <>
          Visibility from /api/v1/cache/user/sessions, which covers {PUBLICITY_WINDOW_LABEL} and not
          the window on the rest of this deck. Reviewer-agent sessions are excluded, and
          repositories are counted per forge, so a GitHub and an Entire repository of the same name
          count as two. Repository visibility is the only signal counted here: a session you shared
          individually out of a private repository is reachable by its link, and is listed on its
          own line below rather than on either side of the split.
        </>
      }
    >
      <Headline>
        {publicity.isUnavailable
          ? "Couldn’t read your repositories."
          : publicity.isEmpty
            ? "No sessions in this window."
            : publicity.isPartial
              ? `A stranger would see about ${share}% of this.`
              : `A stranger would see ${share}% of this.`}
      </Headline>

      <Sub testId="publicity-sub">
        {publicity.isUnavailable
          ? "The visibility read did not come back, so this card is not showing you a zero. Everything else on the deck is unaffected."
          : publicity.isEmpty
            ? `Entire holds no sessions for you across ${PUBLICITY_WINDOW_LABEL}, so there is nothing here to make public yet.`
            : `${repoCountLine(publicity.publicRepos.length, repoTotal)} Anyone who is not a member of your repositories can see the work in the public ones and nothing else. To widen that, make a repository public in its settings.${sampleNote}`}
      </Sub>

      <StatRows rows={rows} />
    </CardFrame>
  )
}
