export function readKeyboard(codes: ReadonlySet<string>): { moveX: number; moveY: number } {
  return {
    moveX: Number(codes.has('ArrowRight') || codes.has('KeyD')) - Number(codes.has('ArrowLeft') || codes.has('KeyA')),
    moveY: Number(codes.has('ArrowDown') || codes.has('KeyS')) - Number(codes.has('ArrowUp') || codes.has('KeyW')),
  };
}
