/** Runner-neutral scaffold. Supply a reviewed mounted browser driver; never run from normal app startup. */
export interface ChatBrowserDriver {
  resetGuest():Promise<void>; login(account:'alice'|'bob'):Promise<void>; logout():Promise<void>;
  openVector():Promise<void>; newChat():Promise<void>; send(message:string):Promise<void>; reload():Promise<void>;
  expectMessage(message:string):Promise<void>; expectNoMessage(message:string):Promise<void>;
  chooseHistory(index:number):Promise<void>; loadOlder():Promise<void>; expectLatestVisible():Promise<void>;
  rememberAnchor():Promise<void>; expectAnchorPreserved():Promise<void>; expectHistoryExhausted():Promise<void>;
  clickGuestSave():Promise<void>; expectSaveConfirmation():Promise<void>; confirmSave():Promise<void>; expectSaved():Promise<void>;
  failedRetry():Promise<void>; deleteCurrent():Promise<void>; verifyDesign():Promise<void>;
  reserveExpiredFilteredTurn():Promise<void>; recoverOriginalRequest():Promise<void>; expectSingleDurablePair():Promise<void>;
}
export async function runBrowserScenarios(driver:ChatBrowserDriver){
  await driver.resetGuest();await driver.openVector();await driver.send('Guest fixture');await driver.verifyDesign();await driver.clickGuestSave();
  await driver.login('alice');await driver.expectSaveConfirmation();await driver.confirmSave();await driver.expectSaved();
  await driver.newChat();await driver.send('Alice private fixture');await driver.reload();await driver.openVector();await driver.expectMessage('Alice private fixture');await driver.expectLatestVisible();
  for(let i=0;i<42;i++)await driver.send(`Pagination fixture ${i}`);
  await driver.reload();await driver.openVector();await driver.expectLatestVisible();
  await driver.rememberAnchor();await driver.loadOlder();await driver.expectAnchorPreserved();
  await driver.rememberAnchor();await driver.loadOlder();await driver.expectAnchorPreserved();await driver.expectHistoryExhausted();
  await driver.send('New message after history exhaustion');await driver.expectLatestVisible();
  await driver.newChat();await driver.send('Second conversation fixture');await driver.chooseHistory(1);await driver.expectMessage('Pagination fixture 41');
  await driver.failedRetry();
  await driver.reserveExpiredFilteredTurn();await driver.reload();await driver.openVector();await driver.recoverOriginalRequest();await driver.expectSingleDurablePair();
  await driver.newChat();await driver.send('Delete fixture');await driver.deleteCurrent();
  await driver.logout();await driver.login('bob');await driver.openVector();await driver.expectNoMessage('Alice private fixture');
}
