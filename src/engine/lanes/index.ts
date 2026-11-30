// Importing this barrel registers all 10 mixer automation lane modules into the registry.
import './volume';
import './lowEQ';
import './midEQ';
import './highEQ';
import './filter';
import './loop';
import './loopIn';
import './fxSend';
import './fxParamK1';
import './fxParamK2';

export { volumeLaneModule } from './volume';
export { lowEqLaneModule } from './lowEQ';
export { midEqLaneModule } from './midEQ';
export { highEqLaneModule } from './highEQ';
export { filterLaneModule, bipolarToLpHz, bipolarToHpHz } from './filter';
export { loopLaneModule } from './loop';
export { loopInLaneModule } from './loopIn';
export { fxSendLaneModule } from './fxSend';
export { fxParamK1LaneModule } from './fxParamK1';
export { fxParamK2LaneModule } from './fxParamK2';
