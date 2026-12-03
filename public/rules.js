// Shared by browser and server: the lobby's chosen rules, without special one-die rounds.
export function validBid(previous, count, face, wildOnes, total) {
  if (
    !Number.isInteger(count) ||
    count < 1 ||
    count > total ||
    !Number.isInteger(face) ||
    face < 1 ||
    face > 6
  )
    return false;
  if (!previous) return true;
  if (wildOnes) {
    if (previous.face === 1 && face !== 1) return count >= 2 * previous.count + 1;
    if (previous.face !== 1 && face === 1)
      return count >= Math.ceil(previous.count / 2);
  }
  return (
    count >= previous.count &&
    face >= previous.face &&
    (count > previous.count || face > previous.face)
  );
}

export function minimumBidCount(previous, face, wildOnes, total) {
  for (let count = 1; count <= total; count++) {
    if (validBid(previous, count, face, wildOnes, total)) return count;
  }
  return null;
}
