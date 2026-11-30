import { Schema } from 'effect'
import { Catalog, Translations } from './model'

export const decodeCatalog = Schema.decodeUnknownEffect(Catalog)
export const decodeTranslations = Schema.decodeUnknownEffect(Translations)
