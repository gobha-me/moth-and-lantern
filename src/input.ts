export function readKeyboard(codes: ReadonlySet<string>): { moveX: number; moveY: number } {
  return {
    moveX: Number(codes.has('ArrowRight')) - Number(codes.has('ArrowLeft')),
    moveY: Number(codes.has('ArrowDown')) - Number(codes.has('ArrowUp')),
  };
}
