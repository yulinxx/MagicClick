export function createLevelSelection() {
  let selectedLevelId: string | null = null;
  return {
    get(): string | null {
      return selectedLevelId;
    },
    set(id: string | null) {
      selectedLevelId = id;
    },
    clear() {
      selectedLevelId = null;
    }
  };
}

export type LevelSelection = ReturnType<typeof createLevelSelection>;
