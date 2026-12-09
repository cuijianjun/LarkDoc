const path = require('path')
const HtmlWebpackPlugin = require('html-webpack-plugin')
const { VueLoaderPlugin } = require('vue-loader')

module.exports = {
  entry: './src/main.js',
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: 'bundle.js',
  },
  mode: 'production',
  resolve: {
    extensions: ['.js', '.mjs', '.json', '.vue'],
    // vue2 需要，避免解析 Vue 的 ESM 构建
    alias: { vue$: 'vue/dist/vue.esm.js' },
  },
  module: {
    rules: [
      { test: /\.vue$/, loader: 'vue-loader' },
      { test: /\.css$/, use: ['style-loader', 'css-loader'] },
      {
        test: /\.(woff2?|eot|ttf|otf|svg)$/,
        use: [{ loader: 'url-loader', options: { limit: 100000, name: 'fonts/[name].[hash:8].[ext]' } }],
      },
    ],
  },
  plugins: [
    new VueLoaderPlugin(),
    new HtmlWebpackPlugin({ template: './index.html' }),
  ],
}
