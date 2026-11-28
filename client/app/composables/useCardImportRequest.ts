/** Navigation intent only: never assigns a cue, starts a timer or selects output. */
export function useCardImportRequest() {
  const request = useState<string>('cards-independent-import-request', () => '');
  const { openCards } = useWorkspaceTab();
  const showProjectSettings = useState('showProjectSettings', () => false);
  function open() {
    showProjectSettings.value = false;
    openCards();
    request.value = crypto.randomUUID();
  }
  return { request, open };
}
