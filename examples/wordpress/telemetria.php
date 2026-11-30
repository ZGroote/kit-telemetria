<?php
/*
 * Plugin Name: Telemetria do site
 * Requires at least: 6.2
 * Coloque em wp-content/plugins/telemetria/, ao lado de telemetria.js, e ative em Plugins.
 */

defined( 'ABSPATH' ) || exit;

add_action( 'wp_enqueue_scripts', function () {
    wp_enqueue_script( 'kit-telemetria', plugins_url( 'telemetria.js', __FILE__ ), array(), null, false );
}, 0 );

add_filter( 'script_loader_tag', function ( $tag, $handle ) {
    if ( 'kit-telemetria' !== $handle ) {
        return $tag;
    }

    $html = new WP_HTML_Tag_Processor( $tag );
    if ( $html->next_tag( 'SCRIPT' ) ) {
        $html->set_attribute( 'data-projeto', 'meu-site' );
        $html->set_attribute( 'data-endpoint', 'https://SEU-ID.supabase.co/functions/v1/coletar' );
    }
    return $html->get_updated_html();
}, 10, 2 );
