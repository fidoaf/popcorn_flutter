import 'package:popcorn_flutter/src/locale/domain/app_language.dart';
import 'package:popcorn_flutter/src/locale/domain/translation.dart';

/// Localized strings used by the media details views.
class DetailsTranslations {
  DetailsTranslations._();

  static const play = Translation({AppLanguage.en: 'Play', AppLanguage.es: 'Reproducir', AppLanguage.ca: 'Reprodueix'});

  static const resume = Translation({AppLanguage.en: 'Resume', AppLanguage.es: 'Reanudar', AppLanguage.ca: 'Reprèn'});

  static const watchAgain = Translation({AppLanguage.en: 'Watch again', AppLanguage.es: 'Volver a ver', AppLanguage.ca: 'Torna a veure'});

  static const newEpisodes = Translation({AppLanguage.en: 'New episodes', AppLanguage.es: 'Nuevos episodios', AppLanguage.ca: 'Episodis nous'});

  static const tba = Translation({AppLanguage.en: 'TBA', AppLanguage.es: 'Por anunciar', AppLanguage.ca: 'Per anunciar'});

  static const release = Translation({AppLanguage.en: 'Release:', AppLanguage.es: 'Estreno:', AppLanguage.ca: 'Estrena:'});

  static const comingSoonWithDate = Translation({AppLanguage.en: 'Coming soon:', AppLanguage.es: 'Próximamente:', AppLanguage.ca: 'Ben aviat:'});

  static const noReviews = Translation({AppLanguage.en: 'No reviews yet', AppLanguage.es: 'Aún no hay reseñas', AppLanguage.ca: 'Encara no hi ha ressenyes'});

  static const overview = Translation({AppLanguage.en: 'Overview', AppLanguage.es: 'Sinopsis', AppLanguage.ca: 'Sinopsi'});

  static const noOverview = Translation({
    AppLanguage.en: 'No overview available.',
    AppLanguage.es: 'No hay sinopsis disponible.',
    AppLanguage.ca: 'No hi ha sinopsi disponible.',
  });

  static const season = Translation({AppLanguage.en: 'season', AppLanguage.es: 'temporada', AppLanguage.ca: 'temporada'});

  static const seasons = Translation({AppLanguage.en: 'seasons', AppLanguage.es: 'temporadas', AppLanguage.ca: 'temporades'});

  static const episode = Translation({AppLanguage.en: 'episode', AppLanguage.es: 'episodio', AppLanguage.ca: 'episodi'});

  static const episodes = Translation({AppLanguage.en: 'episodes', AppLanguage.es: 'episodios', AppLanguage.ca: 'episodis'});

  static const seasonsTitle = Translation({AppLanguage.en: 'Seasons', AppLanguage.es: 'Temporadas', AppLanguage.ca: 'Temporades'});

  static const noEpisodes = Translation({
    AppLanguage.en: 'No episodes available.',
    AppLanguage.es: 'No hay episodios disponibles.',
    AppLanguage.ca: 'No hi ha episodis disponibles.',
  });

  static const episodesError = Translation({
    AppLanguage.en: 'Could not load episodes.',
    AppLanguage.es: 'No se pudieron cargar los episodios.',
    AppLanguage.ca: 'No s\'han pogut carregar els episodis.',
  });

  static const videos = Translation({AppLanguage.en: 'Videos', AppLanguage.es: 'Vídeos', AppLanguage.ca: 'Vídeos'});

  static const watchAvailabilityCredit = Translation({
    AppLanguage.en: 'Availability data by JustWatch',
    AppLanguage.es: 'Datos de disponibilidad de JustWatch',
    AppLanguage.ca: 'Dades de disponibilitat de JustWatch',
  });

  static const related = Translation({AppLanguage.en: 'More like this', AppLanguage.es: 'Títulos relacionados', AppLanguage.ca: 'Títols relacionats'});

  static const personBiography = Translation({AppLanguage.en: 'Biography', AppLanguage.es: 'Biografía', AppLanguage.ca: 'Biografia'});

  static const personKnownFor = Translation({AppLanguage.en: 'Known for', AppLanguage.es: 'Conocido por', AppLanguage.ca: 'Conegut per'});

  static const personBorn = Translation({AppLanguage.en: 'Born', AppLanguage.es: 'Nacimiento', AppLanguage.ca: 'Naixement'});

  static const personDied = Translation({AppLanguage.en: 'Died', AppLanguage.es: 'Fallecimiento', AppLanguage.ca: 'Defunció'});

  static const personLoadError = Translation({
    AppLanguage.en: 'Could not load this person.',
    AppLanguage.es: 'No se pudo cargar esta persona.',
    AppLanguage.ca: 'No s’ha pogut carregar aquesta persona.',
  });

  static const retry = Translation({AppLanguage.en: 'Retry', AppLanguage.es: 'Reintentar', AppLanguage.ca: 'Torna-ho a provar'});

  static const personNoCredits = Translation({
    AppLanguage.en: 'No credited titles available.',
    AppLanguage.es: 'No hay títulos acreditados disponibles.',
    AppLanguage.ca: 'No hi ha títols acreditats disponibles.',
  });

  static const statusReturning = Translation({AppLanguage.en: 'Returning series', AppLanguage.es: 'Serie en emisión', AppLanguage.ca: 'Sèrie en emissió'});

  static const statusPlanned = Translation({AppLanguage.en: 'Planned', AppLanguage.es: 'Planificada', AppLanguage.ca: 'Planificada'});

  static const statusInProduction = Translation({AppLanguage.en: 'In production', AppLanguage.es: 'En producción', AppLanguage.ca: 'En producció'});

  static const statusPostProduction = Translation({AppLanguage.en: 'Post-production', AppLanguage.es: 'Postproducción', AppLanguage.ca: 'Postproducció'});

  static const statusEnded = Translation({AppLanguage.en: 'Ended', AppLanguage.es: 'Finalizada', AppLanguage.ca: 'Finalitzada'});

  static const statusCanceled = Translation({AppLanguage.en: 'Canceled', AppLanguage.es: 'Cancelada', AppLanguage.ca: 'Cancel·lada'});

  static const director = Translation({AppLanguage.en: 'Director', AppLanguage.es: 'Director', AppLanguage.ca: 'Director'});

  static const cast = Translation({AppLanguage.en: 'Cast', AppLanguage.es: 'Reparto', AppLanguage.ca: 'Repartiment'});

  /// Label for the in-player overlay button that reveals cast and info,
  /// similar to Prime Video's X-Ray.
  static const castAndInfo = Translation({AppLanguage.en: 'Cast & info', AppLanguage.es: 'Reparto e info', AppLanguage.ca: 'Repartiment i info'});

  /// Label for the in-player overlay button that lists the series' episodes.
  static const episodesButton = Translation({AppLanguage.en: 'Episodes', AppLanguage.es: 'Episodios', AppLanguage.ca: 'Episodis'});

  static const nowPlaying = Translation({AppLanguage.en: 'Now playing', AppLanguage.es: 'Reproduciendo', AppLanguage.ca: 'Reproduint'});

  static const notYetAired = Translation({AppLanguage.en: 'Not yet aired', AppLanguage.es: 'Aún no emitido', AppLanguage.ca: 'Encara no emès'});

  static const close = Translation({AppLanguage.en: 'Close', AppLanguage.es: 'Cerrar', AppLanguage.ca: 'Tanca'});

  static const share = Translation({AppLanguage.en: 'Share', AppLanguage.es: 'Compartir', AppLanguage.ca: 'Comparteix'});

  static const linkCopied = Translation({
    AppLanguage.en: 'Link copied to clipboard',
    AppLanguage.es: 'Enlace copiado al portapapeles',
    AppLanguage.ca: 'Enllaç copiat al porta-retalls',
  });

  static const watchNow = Translation({AppLanguage.en: 'Watch now', AppLanguage.es: 'Ver ahora', AppLanguage.ca: 'Mira-ho ara'});

  static const outOn = Translation({AppLanguage.en: 'Out on', AppLanguage.es: 'Estreno el', AppLanguage.ca: 'Estrena el'});

  static const comingSoon = Translation({AppLanguage.en: 'Coming soon', AppLanguage.es: 'Próximamente', AppLanguage.ca: 'Ben aviat'});
}
