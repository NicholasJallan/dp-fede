<?php
declare(strict_types=1);

/** Site de plongée : corps de requête ↔ colonnes de la table sites. */
final class SiteRecord
{
    public const MILIEUX = ['En mer', 'Lac', 'Carrière', 'Piscine', 'Autre'];

    /** @return array<string,mixed> ligne du club, 404 sinon */
    public static function findOrAbort(string $clubId, string $siteId): array
    {
        return Db::row('SELECT * FROM sites WHERE id=? AND club_id=?', [$siteId, $clubId])
            ?? Json::abort(404, 'Site introuvable');
    }

    /** @param array<string,mixed> $body */
    public static function validated(array $body): Validate
    {
        $v = new Validate($body);
        $v->required('nom', 'Nom du site')
          ->maxLen('nom', 200, 'Nom du site')
          ->inList('milieu', self::MILIEUX, 'Milieu')
          ->maxLen('ville', 150, 'Ville')
          ->maxLen('pays', 80, 'Pays')
          ->maxLen('pays_code', 3, 'Code pays')
          ->maxLen('region', 150, 'Région')
          ->maxLen('acces_secours', 500, 'Accès secours')
          ->maxLen('caisson', 500, 'Caisson de référence')
          ->abortIfErrors();
        if (!$v->nullable('depart_bord') && !$v->nullable('depart_bateau')) {
            Json::abort(422, 'Indiquer au moins un type de départ (bord ou bateau).');
        }
        return $v;
    }

    /** @return array<string,mixed> colonnes à écrire (création et modification) */
    public static function columns(Validate $v): array
    {
        $coord = $v->arr('coordonnees');
        return [
            'nom'            => $v->str('nom'),
            'milieu'         => $v->str('milieu') ?: 'En mer',
            'profondeur_max' => $v->float('profondeur_max'),
            'coordonnees'    => $coord ? json_encode($coord, JSON_UNESCAPED_UNICODE) : null,
            'notes'          => $v->str('notes'),
            'depart_bord'    => (int)(bool)$v->nullable('depart_bord'),
            'depart_bateau'  => (int)(bool)$v->nullable('depart_bateau'),
            'shot_line'      => (int)(bool)$v->nullable('shot_line'),
            'ville'          => $v->str('ville'),
            'pays'           => $v->str('pays'),
            'pays_code'      => $v->str('pays_code'),
            'region'         => $v->str('region'),
            'acces_secours'  => $v->str('acces_secours'),
            'caisson'        => $v->str('caisson'),
        ];
    }

    public static function decode(array $row): array
    {
        $row['coordonnees']  = $row['coordonnees'] ? json_decode($row['coordonnees'], true) : null;
        $row['depart_bord']  = (bool)($row['depart_bord']   ?? false);
        $row['depart_bateau']= (bool)($row['depart_bateau'] ?? false);
        $row['shot_line']    = (bool)($row['shot_line']     ?? false);
        // Flag « supprimé » consommé par l'outbox côté client pour appliquer le
        // delete dans son store local.
        $row['deleted']      = !empty($row['deleted_at']);
        return $row;
    }
}
