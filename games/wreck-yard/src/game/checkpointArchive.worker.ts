import '../deterministicMath';
import { installCheckpointArchiveWorker } from '@series-inc/rundot-syncplay/browser';
import { createYardRuntime } from '../sim/session';

installCheckpointArchiveWorker(self, createYardRuntime);
