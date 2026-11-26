import { ShareComposer } from "../ShareComposer"
import { CardFrame, type UnwrappedCardProps } from "./CardFrame"

/**
 * Position 10 owns its layout and its registry slot only. The composed image, the per-stat
 * privacy toggles and the download belong to ShareComposer, which mounts in the seam below.
 * Nothing that names a repo, a trail or a prompt appears on this card.
 */
export function ShareCard({ profile }: UnwrappedCardProps) {
  return (
    <CardFrame
      label="Share"
      index={8}
      mark="circle"
      colour="green"
      proof={
        <>
          Every figure comes from /me/recap for {profile.windowLabel}, except the peak hour, which
          comes from /me/activity over a shorter window and says so on the image. No repository
          name, trail title or prompt text can reach an export.
        </>
      }
    >
      {/*
        This card used to print the six figures itself and then show the composer printing the
        same six underneath, with the persona, handle and window repeated in both. In a deck
        whose cards are a fixed height, that second copy cost the room the share controls
        needed, and they ended up below the fold of an inner scroller on the one card whose
        entire job is getting the image out. The preview is the card. One copy.
      */}
      <div data-testid="share-composer-slot">
        <ShareComposer profile={profile} />
      </div>
    </CardFrame>
  )
}
