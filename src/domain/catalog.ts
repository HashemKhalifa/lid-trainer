import { Schema } from 'effect'
import { Catalog, Explanations, Translations } from './model'

export const decodeCatalog = Schema.decodeUnknownEffect(Catalog)
export const decodeTranslations = Schema.decodeUnknownEffect(Translations)
export const decodeExplanations = Schema.decodeUnknownEffect(Explanations)
