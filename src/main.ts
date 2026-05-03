/**
 * main.ts — application entry point.
 *
 * Vite loads this file first. All it does is create the Engine and
 * call start(). Every system is initialized inside Engine's constructor.
 */
import { Engine } from '@/engine/Engine'

const engine = new Engine()
engine.start()
